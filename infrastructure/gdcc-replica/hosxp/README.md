# Replica ฐานข้อมูล hos ของ HOSxP บน GDCC

ตาม [ADR 0010](../../../docs/adr/0010-replicate-hosxp-database-to-gdcc.md) ทำสำเนาครั้งแรกด้วย `mariadb-dump --single-transaction` แทน mariabackup เพราะตาราง MyISAM ที่ถูกเขียนตลอด (ราว 80 GB) จะทำให้ HOSxP บันทึกข้อมูลไม่ได้ราว 30 นาทีถ้าใช้ mariabackup (ดิสก์เขียนได้ราว 42 MB/s วัดเมื่อ 27/11/2569) dump แบบนี้ไม่ใช้ global lock เลย แลกกับตาราง log แบบ MyISAM อาจคลาดเคลื่อนเล็กน้อยในแถวที่เปลี่ยนระหว่าง dump replica จึงไล่ข้อมูลด้วย `slave_exec_mode=IDEMPOTENT` แล้วสลับกลับเป็น `STRICT` เมื่อไล่ทัน

| สคริปต์ | รันที่ | หน้าที่ |
|---|---|---|
| `hos-replica-prepare.sh` | HOSxP | บัญชี `repl_gdcc@127.0.0.1` (REPLICATION SLAVE เท่านั้น), key และ service `gdcc-hosxp-tunnel` (ssh -R 127.0.0.1:3317 → 127.0.0.1:3306), ไฟล์ส่งต่อสำหรับ VM |
| `vm-replica-prepare.sh` | VM | บัญชี `hosxp-tunnel` เปิดได้แค่ remote forward 127.0.0.1:3317 ไม่มี shell ไม่มี -L เก็บรหัส replication ใน `/root/.hosxp-repl.pass` แล้วลบไฟล์ส่งต่อ |
| `hos-seed-dump.sh` | HOSxP | dump ฐาน hos (ไม่รวม `replicate_log%`; ตารางที่ชื่อคอลัมน์ไม่ใช่ภาษาอังกฤษ เช่น `export` ที่ import จาก Excel จะ dump แยกต่อท้ายด้วย utf8mb4 เพราะ dump แบบ binary อ่านไม่ได้ พบเมื่อ 28/11/2569) บีบอัดลงดิสก์ แล้วส่งเข้า inbox บน GDCC พร้อม SHA-256 และตำแหน่ง GTID |
| `vm-seed-resume.sh` | VM | โหลดต่อจากตารางที่ล้ม (เช่น ERROR 1118 Row size too large ที่ต้องปิด `innodb_strict_mode` บน replica ก่อน) โดยส่งหัวไฟล์ dump ก่อนแล้วเริ่มที่ตารางนั้น จากนั้นเริ่ม connection `hosxp` เหมือน `vm-seed-load.sh` |
| `vm-seed-load.sh` | VM | ตรวจ SHA-256 โหลดข้อมูล ตั้ง `gtid_slave_pos` ตั้งให้ connection `hosxp` ข้ามตาราง `hos.replicate_log%` (ถาวรใน `/etc/my.cnf.d/hosxp-replica.cnf`) แล้วเริ่ม connection `hosxp` |

ซ้อมกับ MariaDB 10.11 สองตัวในเครื่องทดสอบแล้ว (27/11/2569): ภาษาไทย tis620 และ blob ถูกต้อง, ตาราง `replicate_log%` ไม่ถูกคัดลอกทั้งใน dump และหลัง dump, ไล่ข้อมูลหลัง dump ทัน; tunnel รับเฉพาะพอร์ต 3317 ปฏิเสธพอร์ตอื่น คำสั่ง shell และ -L

> หมายเหตุ: HOSxP ใช้ `gtid_domain_id=0` ถ้าจะเพิ่ม replication ของฐานอื่น (เช่น Portal) บน VM เดียวกัน ฐานต้นทางนั้นต้องตั้ง `gtid_domain_id` ไม่ใช่ 0 และต้องไม่ใช้ `SET GLOBAL gtid_slave_pos` ทับทั้งค่า (ให้ตั้งเฉพาะ domain ของตัวเอง) ไม่งั้นตำแหน่งของ connection `hosxp` จะเสีย
