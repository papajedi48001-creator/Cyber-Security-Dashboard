# แสดงสถานะ replica HOSxP ในโรงพยาบาลบน Portal

ตาม [ADR 0012](../adr/0012-monitor-in-hospital-hosxp-replica.md) Portal ตรวจสถานะ replica ของ HOSxP ที่อยู่ในโรงพยาบาลทุก 5 นาที แสดงบนหน้า **ภาพรวม** (ช่อง "Replica ฐานข้อมูล") และหน้า **Backup** (การ์ด "Replica ฐานข้อมูล HOSxP ในโรงพยาบาล") Portal อ่านเฉพาะสถานะ replication ไม่อ่านข้อมูลในตาราง และไม่มีปุ่มสั่ง start, stop หรือสลับระบบ

## 1. สร้างบัญชี monitor บนเครื่อง replica

รันบนเครื่อง replica เป็น root (รหัสผ่านเก็บใน Secrets Vault ห้ามใส่ใน git):

```bash
sudo mariadb -e "CREATE USER 'portal-monitor'@'<IP ของ Portal server>' IDENTIFIED BY '<รหัสผ่าน>'; GRANT SLAVE MONITOR ON *.* TO 'portal-monitor'@'<IP ของ Portal server>';"
```

บัญชีนี้มีสิทธิ์ `SLAVE MONITOR` อย่างเดียว อ่านข้อมูลผู้ป่วยไม่ได้ และเข้าได้จาก Portal server เท่านั้น
MariaDB ต้องรับการเชื่อมต่อจาก Portal server ได้ (`bind-address` และ firewall เปิดพอร์ต 3306 ให้เฉพาะ IP ของ Portal server)

## 2. ตั้งค่า Portal

เพิ่มใน environment file ของ Portal แล้ว restart ทั้ง web และ worker:

```bash
HOSXP_LOCAL_REPLICA_MONITOR_URL=mysql://portal-monitor:<รหัสผ่าน>@<IP ของ replica>:3306/
HOSXP_LOCAL_REPLICA_CONNECTION=hosxp
```

ถ้ารหัสผ่านมีอักขระพิเศษ เช่น `@ : / #` ต้องเข้ารหัสแบบ URL ก่อน (เช่น `@` เป็น `%40`)

## 3. ตรวจผล

ภายใน 5 นาทีหลัง restart หน้า Backup ต้องแสดงการ์ด "Replica ฐานข้อมูล HOSxP ในโรงพยาบาล" เป็น "ทำงานปกติ" พร้อมเวลาตรวจล่าสุด

| สถานะ | ความหมาย | ทำอะไร |
|---|---|---|
| ทำงานปกติ | สอง thread ทำงาน ล่าช้า ≤ 300 วินาที | - |
| ล่าช้า | ล่าช้าเกิน 300 วินาทีหรือไม่ทราบ | ดูโหลดของเครื่อง replica |
| หยุดทำงาน | replication thread หยุดหรือมี error | `sudo mariadb -e "SHOW REPLICA 'hosxp' STATUS\G"` บนเครื่อง replica |
| เชื่อมต่อไม่ได้ | Portal ต่อเครื่อง replica ไม่ได้ หรือชื่อ connection ผิด | ตรวจ firewall, บัญชี monitor และ `HOSXP_LOCAL_REPLICA_CONNECTION` |
| ไม่ทราบสถานะ | worker ไม่ได้ตรวจเกิน 15 นาที | ตรวจ worker ของ Portal |

ผิดปกติติดกัน 2 รอบ (10 นาที) worker เปิด incident P3 หมวด `replica_health` แหล่ง `hosxp-local-replica`
replica คัดลอกการลบหรือความเสียหายไปด้วยทันที จึงไม่ใช้แทน backup ของ HOSxP
