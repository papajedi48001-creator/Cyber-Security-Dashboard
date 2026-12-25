# Runbook: เข้าสู่ระบบ Portal ด้วย Provider ID (ผ่าน portal ของโรงพยาบาล)

Security Operations Portal เข้าสู่ระบบด้วย Provider ID ผ่าน Membership Portal (`https://aut-waritch-hosp.moph.go.th`, repo `radius-server`) แบบเดียวกับ BackOffice และ CCTV Dashboard ([ADR 0012](../adr/0012-sign-in-with-provider-id-through-membership-portal.md)) หลังยืนยัน Provider ID ผู้ใช้ยังต้องกรอกรหัส MFA ของ Portal ทุกครั้ง และ login ด้วยชื่อผู้ใช้ รหัสผ่าน และ MFA ยังใช้ได้เสมอเป็นทางสำรอง

ขั้นตอนข้อ 1 และ 2 เปลี่ยนการตั้งค่าเครื่องจริง ต้องได้รับอนุมัติจากโรงพยาบาลก่อน


## 0. ต่อ MOPH ID และ Provider ID ของกระทรวงโดยตรง (แบบ BackOffice, แนะนำ)

ตั้งแต่ [ADR 0021](../adr/0021-sign-in-with-provider-id-directly-like-backoffice.md) Portal ต่อกระทรวงเองได้แบบเดียวกับ BackOffice ไม่ต้องผ่าน portal ของโรงพยาบาล และไม่ต้องอยู่ใน allow list ของ portal ข้อ 1 ถึง 3 ด้านล่างใช้เฉพาะทาง "ผ่าน portal"

1. ขอให้ผู้ดูแล Client ของกระทรวง (ชุดเดียวกับ BackOffice ก็ได้) เพิ่ม Callback URL ของ Portal ใน Client ของ MOPH ID: `PORTAL_BASE_URL` ต่อด้วย `/login/provider-id/callback` (ค่าที่แสดงในหน้าตั้งค่า) ห้ามลบ callback เดิมของ BackOffice
2. เครื่อง Portal ต้องออก https ไป `moph.id.th` และ `provider.id.th` ได้
3. ใส่ Client ID และ secret ทั้ง 4 ค่า ได้ 2 แบบ
   - ในหน้า **ตั้งค่าระบบ › เข้าสู่ระบบด้วย Provider ID** เลือก **MOPH ID และ Provider ID ของกระทรวงโดยตรง** แล้วกรอก หรือ
   - ให้เซิร์ฟเวอร์ส่งค่าเข้า container ด้วยชื่อเดียวกับ BackOffice: `PROVIDER_ID_ENV`, `PROVIDER_ID_HEALTH_CLIENT_ID`, `PROVIDER_ID_CLIENT_ID`, `PROVIDER_ID_HEALTH_CLIENT_SECRET_FILE`, `PROVIDER_ID_SECRET_KEY_FILE` (ไฟล์ secret mount แบบอ่านอย่างเดียว) แล้วเว้นช่องในหน้าตั้งค่าว่าง ค่าเปลี่ยนต้อง restart portal
4. กด **ทดสอบติดต่อกระทรวง** ต้องขึ้นว่าติดต่อได้ แล้วติ๊ก **เปิดใช้** และ **บันทึก**

ผู้ที่เคยผูก Provider ID ผ่าน portal ไว้ ต้องเข้าใหม่ (เป็นคำขอเข้าใช้งาน) หรือผูกใหม่ที่ **บัญชีของฉัน** เพราะบัญชีของกระทรวงกับรหัสสมาชิกของ portal เป็นคนละค่า ผู้ดูแลยกเลิกการผูกเดิมได้ที่ **ตั้งค่าระบบ › ผู้ใช้และสิทธิ์** ระบบไม่เก็บเลขบัตร hash_cid หน่วยงาน หรือตำแหน่ง

## 1. เครือข่าย

- เครื่อง Portal Application Server ต้อง resolve `aut-waritch-hosp.moph.go.th` และเรียก https ไปได้ ตรวจจากเครื่อง Portal:

  ```sh
  curl -s https://aut-waritch-hosp.moph.go.th/.well-known/openid-configuration
  ```

  ต้องได้ JSON ที่มี `ES256` ถ้าได้ 403 ให้แอดมิน portal เพิ่ม IP ของเครื่อง Portal ใน `/etc/nginx/hospital-portal-allow.conf` (บรรทัด `allow <IP>;` ก่อน `deny all;`) แล้วรันบนเครื่อง portal:

  ```sh
  sudo nginx -t && sudo systemctl reload nginx
  ```

- เครื่องที่ทีม IT ใช้เปิด Portal ต้องเปิดหน้า portal ได้ด้วย (อยู่ใน allow list เดียวกัน)
- ถ้า portal ใช้ certificate ภายใน ให้คัดลอกใบรับรอง CA (PEM) ไปวางในหน้าตั้งค่าข้อ 2

## 2. ตั้งค่าใน Portal

1. Security Administrator เปิด **ตั้งค่าระบบ › เข้าสู่ระบบด้วย Provider ID** (`/settings/provider-id`)
2. ใส่ **ที่อยู่ portal** `https://aut-waritch-hosp.moph.go.th` และ **Client ID** เช่น `security-portal`
3. กด **ทดสอบติดต่อ portal** ต้องขึ้น "ติดต่อ portal ได้"
4. กด **สร้าง secret ใหม่** แล้วคัดลอก secret ที่แสดง (แสดงครั้งเดียว ห้ามส่งผ่านแชทหรืออีเมล) หรือวาง secret ที่สร้างไว้แล้ว
5. เลือก **ถามรหัส MFA ของ Portal ต่อหลังเข้าด้วย Provider ID** (ค่าเริ่มต้นคือถาม) ถ้าเอาออก ผู้ใช้เข้าได้ด้วย Provider ID อย่างเดียว เครื่องที่ใช้ร่วมกันต้องออกจากระบบ portal ทุกครั้ง เพราะ portal จำการเข้าระบบไว้ในเบราว์เซอร์ (ADR 0020)
6. ยังไม่ต้องติ๊ก **เปิดใช้** จนกว่าจะลงทะเบียนข้อ 3 เสร็จ แล้วกด **บันทึก**

Callback URL บนหน้านี้มาจาก `PORTAL_BASE_URL` (เช่น `https://<ชื่อ Portal>/login/provider-id/callback`) ใช้ค่านี้ตรงตัวในข้อ 3

## 3. ลงทะเบียน Portal ที่ portal ของโรงพยาบาล

แอดมินของ portal เปิด `/admin/settings` แท็บ **ระบบที่เชื่อม** แล้วใส่

| ช่อง | ค่า |
|---|---|
| ชื่อระบบ | Security Operations Portal |
| Client ID | ค่าเดียวกับข้อ 2 |
| Callback URL | ค่าจากหน้าตั้งค่าข้อ 2 |
| Client secret | secret เดียวกับข้อ 2 |

หรือใช้คำสั่งบนเครื่อง portal (คำสั่งจะถาม secret แบบไม่แสดงบนจอ) แทน `<Callback URL>` ด้วยค่าจากข้อ 2:

```sh
sudo /usr/local/sbin/hospital-backoffice-sso-config add-app --name security-portal --client-id security-portal --redirect-uri '<Callback URL>'
```

จากนั้นกลับไปหน้าตั้งค่าใน Portal ติ๊ก **เปิดใช้** แล้วกด **บันทึก** ต้องขึ้น "พร้อมใช้งาน" และหน้า login จะมีปุ่ม **เข้าสู่ระบบด้วย Provider ID**

## 4. ผู้ใช้ใหม่และการผูกบัญชี

### ผู้ใช้ใหม่: คำขอเข้าใช้งาน

- คนที่กด **เข้าสู่ระบบด้วย Provider ID** ครั้งแรกและยังไม่มีบัญชี Portal จะขึ้น "ส่งคำขอเข้าใช้งานแล้ว รอผู้ดูแลระบบอนุมัติ"
- Security Administrator เปิด **ตั้งค่าระบบ › ผู้ใช้และสิทธิ์** จะเห็นกล่อง **คำขอเข้าใช้งานจาก Provider ID** ตรวจชื่อ ตั้งชื่อผู้ใช้ เลือกบทบาท แล้วกด **อนุมัติ** หรือ **ปฏิเสธ**
- บัญชีที่อนุมัติแล้วเข้าได้ด้วย Provider ID เท่านั้น (ไม่มีรหัสผ่าน) ถ้าเปิด **ถามรหัส MFA ของ Portal** ไว้ ให้กด **รีเซ็ต MFA** ที่ผู้ใช้นั้นเพื่อให้ลงทะเบียนแอป Authenticator ก่อน

### ผู้ใช้เดิม: ผูกบัญชีเอง

- ผู้ใช้ login ด้วยชื่อผู้ใช้ รหัสผ่าน และ MFA ตามเดิม แล้วเปิด **บัญชีของฉัน** กด **ผูก Provider ID** ระบบพาไปยืนยันที่ portal แล้วกลับมาขึ้น "ผูก Provider ID กับบัญชีนี้แล้ว"
- ผู้ใช้ต้องมีสถานะ **อนุมัติ** ใน portal ก่อน
- Provider ID หนึ่งคนผูกได้กับผู้ใช้ Portal คนเดียว บทบาทยังมาจาก Portal
- Security Administrator ดูสถานะและ **ยกเลิกการผูก** ได้ที่หน้า **ตั้งค่าระบบ › ผู้ใช้และสิทธิ์**

## 5. ใช้งานและแก้ปัญหา

| อาการ | สาเหตุและวิธีแก้ |
|---|---|
| "Provider ID ใช้งานไม่ได้ชั่วคราว" | Portal ติดต่อ portal ไม่ได้ ใช้ชื่อผู้ใช้และรหัสผ่านแทน แล้วตรวจข้อ 1 และกดทดสอบในหน้าตั้งค่า |
| portal ขึ้น "คำขอเข้าสู่ระบบไม่ถูกต้อง" | Client ID หรือ Callback URL ที่ลงทะเบียนไม่ตรงกับหน้าตั้งค่า |
| "Provider ID ไม่ยืนยันตัวตน" | secret ไม่ตรงกันสองฝั่ง (สร้างใหม่แล้วลงทะเบียนใหม่) หรือผู้ใช้ไม่มีสถานะอนุมัติใน portal |
| "ส่งคำขอเข้าใช้งานแล้ว" หรือ "ยังรอผู้ดูแลระบบอนุมัติ" | Security Administrator อนุมัติตามข้อ 4 |
| "ยังไม่ได้ลงทะเบียน MFA" หลังอนุมัติ | เปิดถาม MFA ของ Portal อยู่ ให้กด **รีเซ็ต MFA** ที่ผู้ใช้นั้น หรือปิดการถาม MFA |
| รหัส MFA ผิดหรือหมดเวลา (เมื่อเปิดถาม MFA) | ต้องกรอกภายใน 5 นาที ผิดต้องเริ่มใหม่ และนับรวมกับการล็อกบัญชี 5 ครั้ง |

ทุกการผูก ยกเลิก เปลี่ยนการตั้งค่า login สำเร็จและไม่สำเร็จ บันทึกใน audit log โดยไม่บันทึก secret, code หรือ token

## ปิดทันที

ในหน้าตั้งค่า เอาติ๊ก **เปิดใช้** ออกแล้วกด **บันทึก** ปุ่มบนหน้า login หายทันที การ login ด้วยชื่อผู้ใช้และรหัสผ่านใช้ได้ตามเดิม ถ้าต้องการตัดฝั่ง portal ด้วย ให้ลบระบบนี้ในแท็บ **ระบบที่เชื่อม** หรือรันบนเครื่อง portal:

```sh
sudo /usr/local/sbin/hospital-backoffice-sso-config remove-app --name security-portal
```
