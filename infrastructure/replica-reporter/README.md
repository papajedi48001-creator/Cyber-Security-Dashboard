# Replica Reporter

สคริปต์เล็ก ๆ ที่ติดตั้งบนเครื่องฐานข้อมูลแต่ละเครื่อง (master และ replica) แล้วส่งรายงาน `db-replica-report/v1` ไปที่ Portal ทุกนาที เพื่อให้หน้า **MariaDB Replica** แสดงเปอร์เซ็นต์ข้อมูล replica เทียบ master สถานะการทำสำเนา และตารางเปรียบเทียบฐานข้อมูล (ADR 0016)

## อ่านอะไรบ้าง และไม่อ่านอะไร

| อ่าน | วิธี |
|---|---|
| ขนาดและจำนวนตารางของแต่ละฐานข้อมูล | `du` และนับไฟล์ `.frm` ใต้ data directory (อ่านแค่ขนาดไฟล์ ไม่เปิดอ่านเนื้อไฟล์) |
| สถานะ replication (ฝั่ง replica) | `SHOW SLAVE '<connection>' STATUS` ด้วยบัญชีที่มีสิทธิ์ `SLAVE MONITOR` อย่างเดียว |
| ตำแหน่ง binlog (ฝั่ง master) | `SHOW MASTER STATUS`, `SHOW BINARY LOGS` ด้วยบัญชีที่มีสิทธิ์ `BINLOG MONITOR` (หรือ `REPLICATION CLIENT` ใน MariaDB/MySQL รุ่นเก่า) อย่างเดียว |
| พื้นที่ดิสก์ของ data directory | `df` |

ไม่มี `SELECT` บนข้อมูลใด ๆ ไม่มีข้อมูลผู้ป่วยในรายงาน ข้อความ error ของ replication ถูกปิดค่าในเครื่องหมายคำพูดและตัวเลขยาว ๆ ก่อนส่ง และ Portal ปิดซ้ำอีกชั้น

## ไฟล์บนเครื่องฐานข้อมูล (ไม่อยู่ใน git)

| ไฟล์ | สิทธิ์ | เนื้อหา |
|---|---|---|
| `/usr/local/sbin/replica-reporter.sh` | root 0755 | สคริปต์นี้ |
| `/etc/replica-reporter/reporter.conf` | root 0600 | ค่าตาม `reporter.conf.example` |
| `/etc/replica-reporter/my.cnf` | root 0600 | `[client]` user / password / socket ของบัญชี monitor |
| `/etc/replica-reporter/token` | root 0600 | token เดียวกับ `REPLICA_REPORT_TOKEN` ใน Portal |
| `/etc/systemd/system/replica-reporter.{service,timer}` | root 0644 | จาก `systemd/` |

## ทางเชื่อมต่อ

เครื่องฐานข้อมูลส่ง HTTP POST ออกไปที่ Portal พอร์ต `REPORT_PORT` (ค่าเริ่มต้น 8089) ที่ path `/api/replica-reports` พร้อม `Authorization: Bearer <token>` ไม่ต้องเปิดพอร์ตขาเข้าบนเครื่องฐานข้อมูล

ในชุดทดสอบ Docker (`deploy/local`) พอร์ตนี้ฟังเฉพาะ loopback จนกว่าจะตั้ง `REPORT_BIND=0.0.0.0` ใน `deploy/local/.env` และพอร์ตนี้ตอบเฉพาะ path ข้างบน path อื่นตอบ 404

## ตรวจสอบ

```bash
sudo /usr/local/sbin/replica-reporter.sh --dry-run   # ดูรายงานที่จะส่ง โดยไม่ส่ง
sudo systemctl start replica-reporter.service && sudo journalctl -u replica-reporter -n 5 --no-pager
systemctl list-timers replica-reporter.timer
```

บรรทัด `sent replica report for pair ...` แปลว่า Portal รับแล้ว ถ้าได้ `HTTP 401` คือ token ไม่ตรง `HTTP 503` คือ Portal ยังไม่ได้ตั้ง `REPLICA_REPORT_TOKEN` และ `HTTP 000` คือเชื่อมต่อ Portal ไม่ได้ (firewall หรือ `REPORT_BIND`)

## เลิกใช้

```bash
sudo systemctl disable --now replica-reporter.timer
sudo rm -f /etc/systemd/system/replica-reporter.{service,timer} /usr/local/sbin/replica-reporter.sh
sudo rm -rf /etc/replica-reporter && sudo systemctl daemon-reload
# แล้วลบบัญชี monitor: DROP USER 'replica_reporter'@'localhost';
```
