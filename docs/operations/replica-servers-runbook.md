# เพิ่มเครื่อง replica ให้ Portal ตรวจสถานะ

ตาม [ADR 0018](../adr/0018-pull-replica-status-from-servers-added-in-settings.md) Portal เชื่อมต่อไปอ่านสถานะ replication ของเครื่อง replica เองทุก 5 นาที ผลแสดงที่หน้า **MariaDB Replica** และไทล์บนหน้า **ภาพรวม** โมดูล MariaDB Replica ต้องเปิดอยู่ (ตั้งค่าระบบ › โมดูล)

## 1. บนเครื่อง replica (รันเป็น root)

สร้างบัญชี monitor ที่มีสิทธิ์ `SLAVE MONITOR` อย่างเดียว ให้เข้าได้จาก IP ที่เครื่อง replica เห็นว่า Portal เชื่อมต่อมาเท่านั้น และเปิดพอร์ต 3306 ให้ IP นั้นอย่างเดียว:

```bash
PORTAL_IP=<IP ของเครื่องที่รัน Portal>; read -rsp 'รหัสผ่านของ portal-monitor: ' PW; echo
mariadb -e "CREATE USER IF NOT EXISTS 'portal-monitor'@'$PORTAL_IP' IDENTIFIED BY '$PW'; ALTER USER 'portal-monitor'@'$PORTAL_IP' IDENTIFIED BY '$PW'; GRANT SLAVE MONITOR ON *.* TO 'portal-monitor'@'$PORTAL_IP';"; unset PW
systemctl is-active --quiet firewalld && firewall-cmd --permanent --add-rich-rule="rule family=ipv4 source address=$PORTAL_IP port port=3306 protocol=tcp accept" && firewall-cmd --reload
```

ห้ามส่งรหัสผ่านทางแชตหรืออีเมล เก็บใน Secrets Vault

## 2. ใน Portal

1. ตั้งค่าระบบ › **เครื่อง replica** › เพิ่มเครื่อง replica
2. ใส่ชื่อที่แสดง, IP, พอร์ต (3306), บัญชี `portal-monitor`, รหัสผ่าน และชื่อ connection (เช่น `hosxp` ถ้าใช้ multi-source; เว้นว่างถ้าเป็น connection เดียวที่ไม่มีชื่อ)
3. กด **ทดสอบการเชื่อมต่อ** ต้องขึ้นว่า "เชื่อมต่อสำเร็จ · replication ทำงานปกติ"
4. ภายใน 5 นาที หน้า MariaDB Replica จะมีการ์ดของเครื่องนั้น

ไม่ต้อง restart Portal เมื่อเพิ่มหรือแก้เครื่อง ปุ่ม **หยุดตรวจ** แค่ให้ Portal เลิกเชื่อมต่อไปอ่านสถานะ ไม่ได้หยุด replication

## 3. อ่านสถานะ

| สถานะ | ความหมาย | ทำอะไร |
|---|---|---|
| ทำงานปกติ | IO และ SQL thread ทำงาน ล่าช้า ≤ 300 วินาที | - |
| ล่าช้า | ล่าช้าเกิน 300 วินาทีหรือไม่ทราบ | ดูโหลดของเครื่อง replica และเครือข่าย |
| หยุดทำงาน | replication thread หยุดหรือมี error | `mariadb -e "SHOW ALL REPLICAS STATUS\G"` บนเครื่อง replica |
| Portal เชื่อมต่อไปตรวจไม่ได้ | ต่อพอร์ต 3306 ไม่ได้ รหัสผิด IP ของบัญชีไม่ตรง หรือชื่อ connection ผิด | ตรวจ firewall, บัญชี และกด ทดสอบการเชื่อมต่อ |
| ไม่ทราบสถานะ | ไม่มีผลตรวจเกิน 15 นาที | ตรวจว่า worker ของ Portal ทำงานอยู่ |

ผิดปกติติดกัน 2 รอบ (10 นาที) worker เปิด incident P3 หมวด `replica_health` ให้อัตโนมัติ

## 4. เทียบตาราง master / replica

ตาม [ADR 0019](../adr/0019-compare-chosen-tables-between-master-and-replica.md) Portal นับจำนวนแถวและอ่านคีย์ auto-increment ล่าสุดของตารางที่เลือกทั้งสองฝั่ง ตามรอบที่ตั้ง (15-1440 นาที) ผลแสดงที่หน้า MariaDB Replica

1. บน **ทั้ง master และ replica** (รันเป็น root) สร้างบัญชี `portal-compare` ให้สิทธิ์ SELECT **เฉพาะตารางที่จะเทียบ** การสร้างบัญชีบน master ที่ใช้งานจริงต้องได้รับอนุมัติจากโรงพยาบาลก่อน:

   ```bash
   PORTAL_IP=<IP ของเครื่องที่รัน Portal>; read -rsp 'รหัสผ่านของ portal-compare: ' PW; echo
   mariadb -e "CREATE USER IF NOT EXISTS 'portal-compare'@'$PORTAL_IP' IDENTIFIED BY '$PW'; ALTER USER 'portal-compare'@'$PORTAL_IP' IDENTIFIED BY '$PW';"; unset PW
   for T in hos.ovst hos.opitemrece; do mariadb -e "GRANT SELECT ON \`${T%%.*}\`.\`${T#*.}\` TO 'portal-compare'@'$PORTAL_IP';"; done
   mariadb -e "SHOW GRANTS FOR 'portal-compare'@'$PORTAL_IP';"
   ```

   แก้รายการหลัง `for T in` ให้ตรงกับตารางที่จะเทียบ `SHOW GRANTS` ต้องเห็นแค่ `USAGE` และ `SELECT` ของตารางเหล่านั้น ห้าม grant `*.*`
2. เปิดพอร์ต 3306 บนเครื่องนั้นให้ IP ของ Portal เท่านั้น (ดูคำสั่ง firewall ในข้อ 1)
3. ใน Portal: ตั้งค่าระบบ › **เทียบตาราง** › เพิ่มคู่เทียบ ใส่ข้อมูลทั้งสองเครื่อง ตาราง (บรรทัดละ `ฐานข้อมูล.ตาราง`) และรอบ ผลแรกขึ้นภายใน 1-2 นาที

| สถานะ | ความหมาย |
|---|---|
| ตรงกัน | จำนวนแถวและคีย์ล่าสุดเท่ากัน |
| replica ตามหลัง | replica มีแถวน้อยกว่าและคีย์เก่ากว่า เป็นปกติเมื่อมี lag ถ้าไม่หายในรอบถัดไปให้ดูสถานะ replication |
| ไม่ตรงกัน | replica มีแถวมากกว่าหรือคีย์ใหม่กว่า master ควรตรวจว่ามีการเขียนลง replica โดยตรงหรือไม่ |
| อ่านไม่ได้ | ต่อไม่ได้ ไม่มีสิทธิ์ ไม่พบตาราง หรือนับเกิน 60 วินาที ดูข้อความใต้สถานะ |
| ไม่ทราบ | ยังไม่มีผลในสองรอบล่าสุด ตรวจว่า worker ทำงานอยู่ |

ไฟบนภาพเครื่องที่หัวตารางสรุปผลทั้งคู่: เขียว = ตรงกันทุกตาราง เหลือง = มีตารางที่ตามหลัง แดง = มีตารางที่ไม่ตรงกันหรืออ่านไม่ได้ ภาพสีเทาบนพื้นลายทาง = มีตารางที่ยังไม่มีผลล่าสุด ภาพ cloud ใช้เมื่อชื่อคู่มีคำว่า GDCC หรือ cloud หรือเมื่อ replica อยู่หลัง tunnel หรือใช้ IP สาธารณะ

จัดลำดับคอลัมน์ในหน้า MariaDB Replica ได้โดยลากปุ่ม ⠿ ของคู่เทียบขึ้นหรือลง (หรือเลือกปุ่มแล้วกดลูกศรขึ้นลง) ทุกคนเห็นลำดับเดียวกัน

ถ้าต้องการเทียบใหม่ทันทีโดยไม่รอรอบ กด **หยุดเทียบ** แล้ว **เริ่มเทียบ** (กดบันทึกโดยไม่แก้อะไรจะไม่เทียบใหม่) ตารางใหญ่บนเครื่องที่ RAM น้อยอาจนับไม่ทัน 60 วินาทีในรอบแรกหลังรีบูต เพราะข้อมูลยังไม่อยู่ใน RAM

ตารางขนาดใหญ่มาก (InnoDB หลายสิบล้านแถว) นับนานและเพิ่มภาระบน master ให้เลือกเฉพาะตารางสำคัญและตั้งรอบให้ห่าง เช่น 60 นาทีขึ้นไป
