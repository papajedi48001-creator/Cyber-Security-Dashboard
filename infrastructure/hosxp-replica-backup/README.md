# Backup HOSxP รายคืนจากเครื่อง replica

แทนงาน `BACKUP_HOSXP` (BMS HOSxP Backup บน Windows) ที่เคย dump จาก master ทุกคืน 00:01 ตอนนี้ dump จากเครื่อง replica แทน master จึงไม่ต้องรับภาระ dump หลายชั่วโมงทุกคืน

| ไฟล์ | หน้าที่ |
|---|---|
| `hosxp_replica_backup.py` | dump ฐาน `hos` ด้วย `mariadb-dump --single-transaction` (snapshot เดียวที่สอดคล้องกัน replication ไม่ต้องหยุด) บีบอัดลง ZIP แล้วเขียนลงโฟลเดอร์ NAS เดิม ชื่อไฟล์แบบเดิม |
| `systemd/hosxp-replica-backup.service.example` | รันด้วย root บนเครื่อง replica (login ด้วย unix socket ไม่มีรหัสผ่านเก็บไว้ในไฟล์) |
| `systemd/hosxp-replica-backup.timer.example` | ทุกคืน 00:01 |

## ผลที่ได้

- `MySQL_backup_<replica>_hos_<YYYYMMDDHHMMSS>.ZIP` ข้างในมีไฟล์เดียว `hos.sql`
- `MySQL_backup_<replica>_hos_<YYYYMMDDHHMMSS>_log.txt` บันทึกเวลาเริ่ม สถานะ replica ตำแหน่ง GTID และผล
- ระหว่างเขียน ZIP ใช้ชื่อซ่อน `.MySQL_backup_….ZIP.part` เปลี่ยนชื่อเมื่อ dump จบด้วย `-- Dump completed` และอ่านสารบัญ ZIP ได้แล้วเท่านั้น dump ที่ล้มหรือขาดกลางทางจะไม่มี ZIP และ log ขึ้น `FAILED`
- ถ้า replica หยุดหรือล่าช้าเกิน 300 วินาที ยังทำ backup ให้ (ข้อมูลเก่าดีกว่าไม่มี) แต่ log ขึ้น `WARNING` และ service จบด้วยรหัส 3 (failed ใน systemd)

ไฟล์ชื่อและที่อยู่เหมือนเดิม การส่งขึ้น GDCC (`gdcc-hosxp-files`), การเก็บ 15 ชุดบน NAS และหน้า Backup ของ Portal จึงทำงานต่อได้โดยไม่ต้องแก้

## ต่างจาก backup เดิม

- ข้างใน ZIP เป็นไฟล์ SQL ไฟล์เดียว ไม่ใช่ไฟล์รายตารางที่ตั้งรหัสผ่านของ BMS กู้คืนด้วย `unzip -p <ไฟล์>.ZIP hos.sql | mariadb hos` (หรือโปรแกรมที่อ่าน SQL dump ได้) ไม่ใช้โปรแกรม restore ของ BMS
- ZIP ไม่ได้ตั้งรหัสผ่าน ไฟล์มีข้อมูลผู้ป่วย จึงต้องอยู่ใน NAS ที่จำกัดสิทธิ์ และบน GDCC อยู่ในดิสก์เข้ารหัสเท่านั้นเหมือนเดิม
- ข้อมูลเป็นของ replica ณ เวลาที่ dump ถ้า replica ล่าช้า backup ก็ล่าช้าตาม ดูสถานะที่หน้า MariaDB Replica ของ Portal

## ติดตั้ง (ต้องได้รับอนุมัติจากโรงพยาบาลก่อน)

1. NAS (DSM): Control Panel › Shared Folder › `HOSxP_Backup` › Edit › NFS Permissions › Create: Hostname = IP ของเครื่อง replica, Privilege = Read/Write, Squash = No mapping, Security = sys
2. บนเครื่อง replica: mount share แบบอ่าน-เขียนที่ `/mnt/hosxp-backup` (บรรทัด `/etc/fstab` ใช้ `nfs rw,hard,vers=3,_netdev,nofail`)
3. วาง `hosxp_replica_backup.py` ที่ `/opt/hosxp-replica-backup/` และไฟล์ systemd สองไฟล์ที่ `/etc/systemd/system/` (แก้ `REPLICA_ADDRESS`) แล้ว `systemctl daemon-reload && systemctl enable --now hosxp-replica-backup.timer`
4. ปิด task `BACKUP_HOSXP` บน Windows เครื่องเดิม (Disable ไม่ต้องลบ เผื่อย้อนกลับ)
5. ทดสอบหนึ่งรอบลงโฟลเดอร์ทดสอบก่อน: `python3 /opt/hosxp-replica-backup/hosxp_replica_backup.py --dest /mnt/hosxp-backup/HOSxP_Backup_Test --host-label <replica>` แล้วลบโฟลเดอร์ทดสอบเมื่อตรวจผลแล้ว

ย้อนกลับ: `systemctl disable --now hosxp-replica-backup.timer` บนเครื่อง replica แล้ว Enable task `BACKUP_HOSXP` บน Windows

ทดสอบโค้ด: `python3 -m unittest discover -s infrastructure/hosxp-replica-backup/tests`
