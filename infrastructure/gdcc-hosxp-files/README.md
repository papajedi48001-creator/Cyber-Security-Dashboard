# สำเนาไฟล์ backup รายวันของ HOSxP ขึ้น GDCC

ส่งไฟล์ `MySQL_backup_*.ZIP` ที่ระบบ backup ของ HOSxP สร้างทุกคืน ขึ้นไปเก็บบน VM ใน GDCC และลบไฟล์เก่าอัตโนมัติเมื่อพื้นที่ใกล้เต็ม ([ADR 0010](../../docs/adr/0010-replicate-hosxp-database-to-gdcc.md))

| ไฟล์ | หน้าที่ |
|---|---|
| `hosxp_offsite.py upload` | รันบนเครื่อง HOSxP: ส่งไฟล์ที่เขียนเสร็จแล้ว (เก่ากว่า 30 นาที ภายใน 2 วันล่าสุด) ที่ยังไม่เคยส่ง ผ่าน SFTP พร้อมไฟล์ SHA-256 เขียนชื่อขึ้นต้นด้วยจุดแล้วค่อยเปลี่ยนชื่อเมื่อครบ และเขียน Backup Evidence (`hosxp-daily-zip`) ลง outbox |
| `hosxp_offsite.py store` | รันบน VM GDCC ทุก 10 นาที: ตรวจ SHA-256 แล้วย้ายเข้าโฟลเดอร์ที่มีแต่ root อ่านได้ ทำคำขอทำลายไฟล์ที่ Portal อนุมัติและพ้นช่วงพักรอแล้ว จากนั้นถ้าดิสก์เข้ารหัสใช้เกิน 85% ลบไฟล์เก่าสุดทีละไฟล์ โดยเก็บไฟล์ล่าสุดไว้อย่างน้อย 2 ไฟล์ สุดท้ายเขียนไฟล์สถานะให้ Portal |
| `hosxp_offsite.py sync` | รันบน Portal server ทุก 5 นาที: ส่งคำขอที่พ้นช่วงพักรอไปที่ GDCC และดึงไฟล์สถานะกลับมา ([ADR 0011](../../docs/adr/0011-manage-hosxp-backup-files-on-gdcc.md)) |
| `nas_backup_retention.py` | รันบน NAS (Synology Task Scheduler วันละครั้ง 04:45 น.): เก็บ backup ล่าสุดที่สมบูรณ์ 15 ชุด (ZIP + log) ลบชุดที่เก่ากว่านั้น ZIP ที่อ่านไม่ได้ เล็กกว่า 1 GiB หรือเล็กกว่าครึ่งหนึ่งของค่ากลาง 7 ไฟล์ล่าสุด ไม่นับเป็นชุดที่สมบูรณ์ แล้วเขียนไฟล์สถานะ `hosxp-nas-status.json` |
| `hosxp_offsite.py upload --nas-status` | ส่งไฟล์สถานะของ NAS ขึ้น GDCC ทุกรอบ (แม้ไม่มี ZIP ใหม่) เพื่อให้หน้า backup ของ Portal แสดงฝั่ง NAS คู่กับฝั่ง GDCC แบบดูอย่างเดียว |
| `sshd-hosxp-upload.conf.example` | บัญชี `hosxp-upload` ใช้ได้แค่ SFTP ใน chroot ที่มีโฟลเดอร์ `inbox` เท่านั้น อ่านหรือลบไฟล์ที่เก็บแล้วไม่ได้ |
| `systemd/*.example` | upload 05:00, 08:00, 12:00 น. (รอบหลังส่งเฉพาะไฟล์ที่ยังไม่ถึง), `hosxp-offsite-upload-file@` สำหรับอัปโหลดเอง, store ทุก 10 นาที และ `portal-gdcc-files-sync` บน Portal server ทุก 5 นาที |

## กติกาสำคัญ

- ไฟล์ที่เล็กกว่าครึ่งหนึ่งของค่ากลาง 7 ไฟล์ล่าสุดที่ส่งไปแล้วจากเครื่องเดียวกัน (เทียบเฉพาะชื่อที่ขึ้นต้นเหมือนกัน เช่น `MySQL_backup_192.168.1.252_hos_`) หรือเล็กกว่า 1 GiB จะไม่ถูกส่ง และบันทึกเป็น FAILED เพราะแปลว่า backup คืนนั้นเสีย (เช่นไฟล์ 56 KB ของวันที่ 25/11/2569)
- ไฟล์ที่อ่านสารบัญ ZIP ไม่ได้ (backup หยุดกลางคันจนไฟล์ขาดท้าย) จะไม่ถูกส่งเช่นกัน และบันทึกเป็น FAILED
- ไฟล์ตารางข้างใน ZIP ตั้งรหัสผ่านไว้โดยโปรแกรม backup ของ HOSxP (ตรวจแล้ว 27/11/2569: 7,050 ไฟล์) จึงตรวจเนื้อในไม่ได้หากไม่มีรหัสผ่าน **ห้ามเก็บรหัสผ่านนี้ไว้บน VM GDCC** ให้เก็บแยกในที่ปลอดภัยของโรงพยาบาล เพราะถ้าหายจะกู้คืนจากไฟล์บน GDCC ไม่ได้
- ไฟล์ backup มีข้อมูลผู้ป่วย: บน GDCC เก็บในดิสก์เข้ารหัส LUKS (`/srv/secure`) ร่วมกับ replica และส่งผ่าน SSH เท่านั้น
- เมื่อดิสก์ถูกล็อก (หลังรีบูตก่อนรัน `replica-unlock`) การส่งจะล้มเหลวและบันทึก FAILED แล้วส่งใหม่รอบถัดไป
- log และ evidence ไม่มีที่อยู่ GDCC หรือ path ของ key
- สร้าง Backup Job ชื่อ `hosxp-daily-zip` ในหน้า Backup ของ Portal (ปลายทาง `GDCC`, รอบ 24 ชม.) ก่อนส่ง evidence เข้า Portal

## เก็บ backup บน NAS 15 ชุด

เครื่อง HOSxP mount share ของ NAS แบบอ่านอย่างเดียว การลบไฟล์เก่าจึงต้องรันบน NAS เอง

กติกาการลบ:

- นับเฉพาะชุดที่ ZIP อ่านสารบัญได้ (สมบูรณ์) ไฟล์เสียแบบวันที่ 25/11/2569 ไม่นับรวม 15 ชุด ไฟล์ดีจึงไม่ถูกลบแทนไฟล์เสีย
- ถ้าชุดที่สมบูรณ์มีน้อยกว่า 15 ชุด จะไม่ลบอะไรเลย
- ไฟล์ที่เพิ่งถูกแก้ภายใน 60 นาที (backup ยังเขียนอยู่) ไม่นับและไม่ลบ
- ลบเฉพาะไฟล์ชื่อ `MySQL_backup_*.ZIP` และ `MySQL_backup_*_log.txt` ในโฟลเดอร์นั้นเท่านั้น ไม่แตะโฟลเดอร์ย่อยหรือไฟล์อื่น
- Portal ไม่มีปุ่มลบหรือสั่ง backup จำนวนชุดที่เก็บตั้งที่ `--keep` ใน Task Scheduler เท่านั้น
- ถ้าไฟล์สถานะไม่ถูกส่งมาเกิน 26 ชม. Portal แสดงเป็น "ข้อมูลเก่า" ไม่ใช่ "ปกติ"

ติดตั้งบน Synology (DSM 7 มี `python3` มาให้แล้ว):

1. Control Panel > Shared Folder > Create ชื่อ `ops_scripts` บน volume เดียวกับ `HOSxP_Backup` ให้เฉพาะ administrators เข้าได้ ไม่เปิด NFS/SMB ให้คนอื่น
2. File Station: อัปโหลด `nas_backup_retention.py` เข้า `ops_scripts`
3. Control Panel > Task Scheduler > Create > Scheduled Task > User-defined script, User: `root`, Schedule: ทุกวัน 04:45, Task Settings > Run command:

   ```bash
   python3 /volume2/ops_scripts/nas_backup_retention.py --folder /volume2/HOSxP_Backup/HOSxP_Backup_Daily --status /volume2/HOSxP_Backup/HOSxP_Backup_Daily/hosxp-nas-status.json --keep 15 --dry-run
   ```

   รันครั้งแรกด้วย `--dry-run` (ไม่ลบจริง) แล้วดู `deleted_files` ในไฟล์สถานะ ถ้าถูกต้องค่อยเอา `--dry-run` ออก
4. บนเครื่อง HOSxP เพิ่ม `--nas-status /mnt/mariadb-migration-ro/HOSxP_Backup_Daily/hosxp-nas-status.json` ให้ `hosxp-offsite-upload.service` (ดู `systemd/hosxp-offsite-upload.service.example`)

## หน้าไฟล์ backup ใน Portal (ADR 0011)

หน้า **ไฟล์ Backup HOSxP** (`/backups/files`) แสดงสองส่วนในหน้าเดียว

**NAS ในโรงพยาบาล** (ดูอย่างเดียว): scheduled task บน NAS เก็บชุดล่าสุด 15 ชุดและลบที่เหลือเอง แล้วเขียนไฟล์สถานะ เครื่อง HOSxP ส่งไฟล์นี้ขึ้น GDCC เป็น `/inbox/hosxp-nas-status.json` ทุกรอบ store ย้ายไปไว้ที่ `status/nas-status.json` และ sync ดึงมาไว้ข้าง `status.json` ของ Portal หน้าแสดงจำนวนชุดที่มี วันที่ขาด พื้นที่ NAS ผลรอบล่าสุด และไฟล์ที่ถูกลบ ถ้าไม่ได้รับรายงานเกิน 26 ชั่วโมงจะขึ้นว่า "ไม่ได้รับรายงาน"

**สำเนาบน GDCC**: แสดงไฟล์ที่เก็บอยู่ ขนาด ผลตรวจ checksum วันที่ขาดไฟล์ พื้นที่ดิสก์ และไฟล์ที่ระบบลบอัตโนมัติ ข้อมูลมาจากไฟล์สถานะที่ store เขียน ถ้าไม่ได้รับเกิน 30 นาทีจะขึ้นว่า "ข้อมูลไม่เป็นปัจจุบัน"

การทำลายไฟล์ก่อนถึงเกณฑ์ลบอัตโนมัติ:

1. Security Operator หรือ Administrator กด "ขอทำลายไฟล์นี้" ใส่เหตุผล และติ๊กยืนยัน (ไฟล์ล่าสุด 2 ไฟล์ขอไม่ได้)
2. Security Administrator **อีกคน** อนุมัติหรือไม่อนุมัติ
3. หลังอนุมัติมีช่วงพักรอ 24 ชั่วโมง ผู้เสนอหรือ Administrator ยกเลิกได้ตลอดช่วงนี้
4. พ้นช่วงพักรอ worker เขียนคำขอลง outbox แล้ว sync ส่งไป GDCC
5. store บน GDCC ตรวจซ้ำ (ชื่อไฟล์ ขนาด ไม่ใช่ไฟล์ล่าสุด และเวลาพักรอ) แล้วจึงลบ ผลกลับมาในไฟล์สถานะและบันทึกในคำขอ

อัปโหลดเอง (manual) เมื่อวันไหนขาดไฟล์ ส่งไม่สำเร็จ หรือต้องการส่งไฟล์ใดใหม่: รันบนเครื่อง HOSxP

```
sudo systemctl start hosxp-offsite-upload-file@2026-11-28.service   # ตามวันที่ backup
sudo systemctl start hosxp-offsite-upload-file@<ชื่อไฟล์>.service    # หรือตามชื่อไฟล์
sudo journalctl -u hosxp-offsite-upload-file@2026-11-28.service       # ดูผล
```

- ใช้ key และ sandbox เดียวกับรอบอัตโนมัติ ส่งได้แม้ไฟล์เก่ากว่า 2 วัน เคยส่งแล้ว หรือเคยถูกปฏิเสธ แต่ยังตรวจขนาดและสารบัญ ZIP เหมือนเดิม
- ถ้ารอบอัตโนมัติกำลังส่งอยู่จะขึ้น `upload.busy` ให้สั่งใหม่เมื่อรอบนั้นจบ
- เมนู ⋮ ในหน้า Portal และช่องวันที่ขาดจะแสดงคำสั่งของไฟล์หรือวันนั้นให้คัดลอก Portal ไม่ได้สั่งอัปโหลดเอง แล้วติดตามจนไฟล์ถึง GDCC และ checksum ตรง
- ติดตั้ง `systemd/hosxp-offsite-upload-file@.service.example` เป็น `/etc/systemd/system/hosxp-offsite-upload-file@.service` แล้ว `systemctl daemon-reload` (ต้องได้รับอนุมัติจากโรงพยาบาลก่อน)

Portal ไม่ต่อ GDCC เอง บัญชี `portal-ops` บน VM ใช้ได้แค่ SFTP ใน `/srv/secure/ops`: อ่าน `status/status.json` และเขียนลง `requests/` เท่านั้น มองไม่เห็นไฟล์ backup

ติดตั้ง (ต้องได้รับอนุมัติจากโรงพยาบาลก่อน เพราะเป็นการเปลี่ยนแปลง production):

1. VM GDCC: รัน `gdcc-vm-setup.sh` เวอร์ชันนี้ (สร้าง `portal-ops`, `/srv/secure/ops` และเพิ่มตัวเลือกให้ store)
2. Portal server: `ssh-keygen -t ed25519 -f /etc/portal-gdcc-files/portal-ops_ed25519 -N ''` ให้ผู้ใช้ `portal` อ่านได้ แล้วนำ public key ไปใส่ `/home/portal-ops/.ssh/authorized_keys` บน VM และเพิ่ม host key ของ VM ใน `known_hosts` ของผู้ใช้ `portal`
3. Portal server: สร้าง `/var/spool/portal/gdcc-requests` และ `/var/lib/portal/gdcc-files` (เจ้าของ `portal`) ติดตั้ง `portal-gdcc-files-sync.service/.timer` จาก `systemd/*.example` (แก้ `GDCC_VM_ADDRESS`)
4. `.env` ของ Portal: `GDCC_FILES_STATUS_PATH=/var/lib/portal/gdcc-files/status.json` และถ้าจะเปิดคำขอทำลาย `GDCC_FILES_REQUESTS_OUTBOX=/var/spool/portal/gdcc-requests` จากนั้น restart web และ worker
5. ถ้ายังไม่ตั้ง `GDCC_FILES_REQUESTS_OUTBOX` หน้านี้ดูได้อย่างเดียว

## ดาวน์โหลดไฟล์ backup จาก GDCC (ADR 0017)

ใช้เมื่อชุดใน NAS ใช้ไม่ได้ (NAS เร็วกว่ามาก) บัญชี `hosxp-restore` บน VM ใช้ได้แค่ SFTP แบบอ่านอย่างเดียวใน `/srv/secure/hosxp-backups` รับเฉพาะ key ที่ลงทะเบียนและจาก IP ของโรงพยาบาล ลบหรือเขียนไม่ได้ เข้า shell ไม่ได้

ติดตั้ง (ต้องได้รับอนุมัติจากโรงพยาบาลก่อน):

1. เครื่องที่จะใช้ดาวน์โหลด: สร้าง key `%USERPROFILE%\.ssh\gdcc_restore` (ตั้ง passphrase) ส่ง public key และ `hosxp_offsite.py` ขึ้น `/tmp` ของ VM
2. VM GDCC: `sudo bash restore-account-setup.sh /tmp/gdcc_restore.pub <IP ขาออกของโรงพยาบาล>` สคริปต์สร้างบัญชี ตั้งสิทธิ์ไฟล์เป็น `0640 root:hosxp-restore` เพิ่ม `--reader-group hosxp-restore` ให้ store และเพิ่ม `Match User hosxp-restore` ใน sshd
3. `.env` ของ Portal: `GDCC_RESTORE_DESTINATION=hosxp-restore@<ที่อยู่ VM>` แล้ว restart เมนู ⋮ ของแต่ละไฟล์จะแสดงคำสั่ง PowerShell (เฉพาะ Security Administrator) ที่ดาวน์โหลดแบบต่อจากเดิมได้ แล้วตรวจ SHA-256

Portal ไม่ได้ดาวน์โหลดเองและไม่ถือ key ของ `hosxp-restore`

## ทดสอบ

```bash
python3 -m unittest discover -s infrastructure/gdcc-hosxp-files/tests -v
```
