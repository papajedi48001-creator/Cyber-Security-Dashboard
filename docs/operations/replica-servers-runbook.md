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
