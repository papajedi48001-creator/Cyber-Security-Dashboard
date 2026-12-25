# Replica ที่สองของ HOSxP (replica2)

สำเนาอ่านอย่างเดียวชุดที่สองของ HOSxP-Master บนเครื่อง Proxmox เครื่องใหม่ ตั้งค่าเหมือน replica ตัวแรก (ทุกฐานข้อมูล, MariaDB 10.11, `lower_case_table_names=1`, tis620, read-only) ต่างกันแค่ `server_id` (1002) และชื่อ relay log

**ต่างจากตัวแรกตรงวิธีตั้งต้น:** ตัวแรกใช้ `mariadb-dump` จาก master แล้วโหลดทีละคำสั่ง ใช้เวลา 9 ชั่วโมง replica2 คัดลอกไฟล์ฐานข้อมูลจาก **replica ตัวแรก** ด้วย `mariabackup` ส่งผ่าน LAN แบบเข้ารหัส (ncat TLS) จึงไม่แตะ master เลย และเร็วกว่ามาก จากนั้น replica2 ต่อ replication ตรงจาก master ที่ตำแหน่ง GTID ที่ได้จาก `xtrabackup_slave_info` จึงไม่ขึ้นกับ replica ตัวแรกหลังตั้งต้นเสร็จ

ระหว่างคัดลอกตาราง MyISAM ตัวแรกจะหยุดเขียนตาราง MyISAM ชั่วคราว (BACKUP STAGE) replication ของตัวแรกจึงช้าลงช่วงนั้นแล้วตามทันเอง หน้า MariaDB Replica อาจแจ้งเตือน lag ช่วงสั้นๆ ไม่ต้องทำอะไร ไม่ควรรันช่วง backup กลางคืน (สคริปต์ส่งจะไม่เริ่มถ้า `hosxp-replica-backup` กำลังทำงาน)

| สคริปต์ | รันที่ | หน้าที่ |
|---|---|---|
| `r2-host-create-vm.sh` | Proxmox host เครื่องใหม่ | สร้าง VM: RAM = RAM เครื่อง − 12 GB, core ≤ 16, ดิสก์ OS 100 GB + ดิสก์ข้อมูล (≤ 1500 GB) บน `local-lvm` แล้วบูต ISO AlmaLinux |
| `r2-vm-setup.sh` | VM replica2 | ฟอร์แมตดิสก์ข้อมูลว่างเป็น XFS, ติดตั้ง MariaDB 10.11 + mariabackup + ncat, ตั้งค่าเหมือนตัวแรก |
| `r254-repl-account-r2.sh` | HOSxP-Master | บัญชี `repl_r2@<IP VM>` (REPLICATION SLAVE เท่านั้น) และไฟล์ส่งต่อรหัส |
| `r2-clone-receive.sh` | VM replica2 (เริ่มก่อน) | ตรวจความพร้อม, ล้าง datadir ที่ยังว่าง, เปิด firewall ชั่วคราวเฉพาะ IP ตัวแรก, รับ stream, `mariabackup --prepare`, เริ่ม replication `hosxp` แบบ STRICT |
| `r2-clone-send.sh` | replica ตัวแรก | ตรวจว่า replication ทำงานและรายการตารางที่ข้ามตรงกัน แล้วส่ง `mariabackup --stream` |
| `hosxp-filter-install.sh` | replica ทุกตัว | ทำให้รายการตารางที่ข้ามยังมีผลหลังรีบูต (ดูด้านล่าง) |
| `r2-common.sh` | — | รายการตารางที่ข้าม (`R2_IGNORE_LIST`) และพอร์ต ใช้ร่วมกัน |

## ตารางที่ไม่ทำสำเนา

เหมือนตัวแรก: `mysql.%`, `hos.replicate_log%`, ฐาน `test` และ `testdb` (ตารางพักรายงานที่ถูกลบสร้างใหม่ทั้งวัน), `aaa.reportcovidall`, `hos.metformin`, `palliative.c349` (ชื่อคอลัมน์ภาษาไทยที่ dump ไม่ได้) สคริปต์ส่งจะหยุดถ้ารายการบนตัวแรกไม่ตรงกับ `R2_IGNORE_LIST`

## ข้อที่เจอในการซ้อม: ตัวกรองใน my.cnf ไม่มีผลหลังรีบูต

ใน MariaDB 10.11.14 ค่า `hosxp.replicate_wild_ignore_table` ใน my.cnf แสดงใน `SHOW SLAVE STATUS` หลังรีบูต แต่ไม่กรองจริง การเขียนตาราง `test.%` ครั้งแรกบน master จะทำให้ replication หยุดด้วย `Table 'test.tmpdata' doesn't exist` ใช้ได้เฉพาะ `SET GLOBAL replicate_wild_ignore_table` ภายใต้ `default_master_connection='hosxp'` `hosxp-filter-install.sh` จึงตั้ง `skip_slave_start` และเพิ่ม `ExecStartPost` ให้ `mariadb.service` ตั้งรายการแล้วเริ่ม `hosxp` ทุกครั้งที่ MariaDB เริ่ม ควรติดตั้งบน replica ตัวแรกด้วย

## การซ้อม

ซ้อมด้วย MariaDB 10.11.14 สามตัวในเครื่องทดสอบ (25/12/2569): master (binlog ROW), replica ตัวแรกแบบ connection `hosxp` พร้อมรายการตารางที่ข้าม และ replica2 ว่าง ระหว่าง clone มีการเขียน InnoDB, MyISAM และ `test.tmpdata` บน master ต่อเนื่อง ผล: ได้ GTID จาก `xtrabackup_slave_info` (multi-source), replica2 ตามทัน, `CHECKSUM TABLE` ของตาราง InnoDB และ MyISAM ตรงกันทั้งสามตัว, ไฟล์ส่งต่อรหัสถูก shred, หลังรีบูตพร้อม `hosxp-filter-install.sh` ยังข้าม `test.%` ได้ ข้อสังเกต: `--safe-slave-backup` ไม่ทำงานกับ connection ที่มีชื่อ (mariabackup แจ้งว่า "host is not a slave") แต่ข้อมูลยังสอดคล้องกันเพราะ BACKUP STAGE กันการเขียน MyISAM จนจบการคัดลอก
