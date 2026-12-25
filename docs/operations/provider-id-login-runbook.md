# Runbook: เข้าสู่ระบบ Portal ด้วย Provider ID (MOPH ID + Provider ID โดยตรง)

Security Operations Portal เข้าสู่ระบบด้วย Provider ID โดยคุยกับ MOPH ID (`moph.id.th`) และ Provider ID (`provider.id.th`) ของกระทรวงเอง
แบบเดียวกับ BackOffice ไม่ผ่าน portal ของโรงพยาบาล (`aut-waritch-hosp.moph.go.th`) อีกแล้ว ([ADR 0021](../adr/0021-sign-in-with-provider-id-directly-like-backoffice.md))
เหตุผลคือ portal ของโรงพยาบาลตอบเฉพาะเครื่องที่อยู่ใน nginx allow list ทำให้ Portal ขึ้น "Provider ID ใช้งานไม่ได้ชั่วคราว" (18 ธ.ค. 2569)

หลังยืนยัน Provider ID ผู้ใช้ยังต้องกรอกรหัส MFA ของ Portal (ปิดได้ในหน้าตั้งค่า) และ login ด้วยชื่อผู้ใช้ รหัสผ่าน และ MFA ยังใช้ได้เสมอเป็นทางสำรอง

ข้อ 1 และ 2 เปลี่ยนการตั้งค่าเครื่องจริงหรือการลงทะเบียนกับกระทรวง ต้องได้รับอนุมัติจากโรงพยาบาลก่อน

## 1. เครือข่าย

- เครื่อง Portal ต้องออก https (พอร์ต 443) ไปที่ `moph.id.th` และ `provider.id.th` ได้ ตรวจจากเครื่อง Portal:

  ```sh
  curl -sS -o /dev/null -w '%{http_code}\n' https://moph.id.th/ ; curl -sS -o /dev/null -w '%{http_code}\n' https://provider.id.th/
  ```

  ต้องได้ตัวเลข HTTP ทั้งสองบรรทัด (เช่น 200, 302 หรือ 404 ก็ได้) ถ้าได้ `Could not resolve host` ให้ตรวจ DNS ถ้าค้างหรือ `Connection refused` ให้ตรวจ firewall ขาออก

- ถ้า Portal รันใน Docker ให้ตรวจจากใน container ด้วย (แทน `<ชื่อ container web ของ Portal>` ด้วยชื่อจริงจาก `docker ps`):

  ```sh
  docker exec <ชื่อ container web ของ Portal> node -e "Promise.all(['https://moph.id.th/','https://provider.id.th/'].map(u=>fetch(u,{redirect:'manual'}).then(r=>u+' '+r.status).catch(e=>u+' '+(e.cause?.code||e.message)))).then(r=>console.log(r.join('\n')))"
  ```

- เบราว์เซอร์ของผู้ใช้ต้องเปิด `https://moph.id.th` ได้ portal ของโรงพยาบาลกับ allow list ของมันไม่เกี่ยวกับการ login ของ Portal แล้ว

## 2. ลงทะเบียน Callback URL กับ MOPH ID

Callback URL ของ Portal คือ `PORTAL_BASE_URL` + `/login/provider-id/callback` ดูค่าจริงได้ที่หน้าตั้งค่าในข้อ 3 เช่น

`https://<ที่อยู่ของ Portal>/login/provider-id/callback`

- ใช้ client PRD เดิมที่ BackOffice และ portal ของโรงพยาบาลใช้อยู่ได้ ถ้าเพิ่ม Callback URL ของ Portal ต่อท้ายรายการของ client MOPH ID ได้ ห้ามลบ callback เดิม (Wi-Fi portal และ BackOffice ใช้อยู่)
- ถ้าเพิ่มไม่ได้ (เช่น กระทรวงไม่รับ IP ภายใน) ให้ขอ client ใหม่ทั้ง MOPH ID และ Provider ID หรือให้ Portal มีชื่อโดเมนแบบเดียวกับ BackOffice (`office-waritch-hosp.moph.go.th`) แล้วตั้ง `PORTAL_BASE_URL` เป็นชื่อนั้น
- secret ของ client เดิมอยู่บนเครื่อง portal ของโรงพยาบาลที่ `/etc/hospital-provider-id/health-prd.client-secret` และ `/etc/hospital-provider-id/provider-prd.client-secret` ห้ามวาง secret ในแชท อีเมล Git หรือ command line

## 3. ตั้งค่าใน Portal

1. Security Administrator เปิด **ตั้งค่าระบบ › เข้าสู่ระบบด้วย Provider ID** (`/settings/provider-id`)
2. เลือก **สภาพแวดล้อม** `prd` (ใช้งานจริง)
3. ใส่ **Client ID ของ MOPH ID** และ **Client secret ของ MOPH ID**
4. ใส่ **Client ID ของ Provider ID** และ **Secret key ของ Provider ID**
5. กด **ทดสอบติดต่อ MOPH ID และ Provider ID** ต้องขึ้น "ติดต่อได้ทั้ง MOPH ID และ Provider ID" ถ้าไม่ได้ ข้อความจะบอกสาเหตุ (DNS, firewall หรือใบรับรอง) ให้กลับไปข้อ 1
6. เลือก **ถามรหัส MFA ของ Portal ต่อหลังเข้าด้วย Provider ID** (ค่าเริ่มต้นคือถาม) ถ้าเอาออก เครื่องที่ใช้ร่วมกันต้องออกจากระบบ MOPH ID ทุกครั้ง (ADR 0020)
7. ติ๊ก **เปิดใช้** แล้วกด **บันทึก** ต้องขึ้น "พร้อมใช้งาน" และหน้า login มีปุ่ม **เข้าสู่ระบบด้วย Provider ID**

secret ทั้งสองถูกเข้ารหัสด้วยกุญแจจาก `TOTP_ENCRYPTION_KEY` ก่อนเก็บ ไม่แสดงอีก และไม่ลง audit log เว้นช่อง secret ว่างไว้ = ใช้ค่าเดิม

### ใช้ client ชุดเดียวกับ BackOffice จากไฟล์บนเครื่อง (ไม่ต้องวาง secret ในหน้าเว็บ)

ถ้าเครื่องที่รัน Portal มี secret ของ BackOffice อยู่แล้ว ให้ส่งค่าเข้า Portal ด้วยชื่อเดียวกับ BackOffice แล้วเปิด Portal ใหม่:

| ค่า | ความหมาย |
|---|---|
| `PROVIDER_ID_ENV` | `prd` หรือ `uat` |
| `PROVIDER_ID_HEALTH_CLIENT_ID` | Client ID ของ MOPH ID |
| `PROVIDER_ID_HEALTH_CLIENT_SECRET_FILE` | ไฟล์ secret ของ MOPH ID |
| `PROVIDER_ID_CLIENT_ID` | Client ID ของ Provider ID |
| `PROVIDER_ID_SECRET_KEY_FILE` | ไฟล์ secret key ของ Provider ID |

ถ้า Portal รันใน Docker ต้อง mount ไฟล์ secret เข้า container ด้วย ช่องที่เว้นว่างในหน้าตั้งค่าจะใช้ค่าเหล่านี้ (หน้าเว็บบอกว่า "จากเซิร์ฟเวอร์") แล้วติ๊ก **เปิดใช้** และกด **บันทึก** ตามข้อ 7 ค่าที่ใส่ในหน้าเว็บชนะค่าบนเครื่องเสมอ

## 4. ผู้ใช้ใหม่และการผูกบัญชี

### ผู้ใช้ใหม่: คำขอเข้าใช้งาน

- คนที่กด **เข้าสู่ระบบด้วย Provider ID** ครั้งแรกและยังไม่มีบัญชี Portal จะขึ้น "ส่งคำขอเข้าใช้งานแล้ว รอผู้ดูแลระบบอนุมัติ"
- Security Administrator เปิด **ตั้งค่าระบบ › ผู้ใช้และสิทธิ์** จะเห็นกล่อง **คำขอเข้าใช้งานจาก Provider ID** พร้อมชื่อภาษาไทยจาก Provider ID ตั้งชื่อผู้ใช้ เลือกบทบาท แล้วกด **อนุมัติ** หรือ **ปฏิเสธ**
- บัญชีที่อนุมัติแล้วเข้าได้ด้วย Provider ID เท่านั้น (ไม่มีรหัสผ่าน) ถ้าเปิด **ถามรหัส MFA ของ Portal** ไว้ ให้กด **รีเซ็ต MFA** ที่ผู้ใช้นั้นเพื่อให้ลงทะเบียนแอป Authenticator ก่อน

### ผู้ใช้เดิม: ผูกบัญชีเอง (ต้องผูกใหม่หลังเปลี่ยนเป็นแบบตรง)

- การผูกที่เคยทำผ่าน portal ของโรงพยาบาลใช้เข้าสู่ระบบไม่ได้แล้ว เพราะตัวตนเปลี่ยนจากรหัสสมาชิกของ portal เป็น `account_id` ของ Provider ID หน้า **บัญชีของฉัน** จะบอกว่า "ผูกไว้ผ่าน portal ของโรงพยาบาลแบบเดิม"
- ผู้ใช้ login ด้วยชื่อผู้ใช้ รหัสผ่าน และ MFA ตามเดิม เปิด **บัญชีของฉัน** กด **ผูก Provider ID ใหม่** ระบบพาไปยืนยันที่ MOPH ID แล้วกลับมาขึ้น "ผูก Provider ID กับบัญชีนี้แล้ว" (การผูกใหม่แทนที่ของเดิม)
- ถ้าผู้ใช้เดิมกดปุ่ม Provider ID ที่หน้า login ก่อนผูกใหม่ ระบบจะสร้างคำขอเข้าใช้งาน ให้ Security Administrator **ปฏิเสธ** คำขอนั้นแล้วให้ผู้ใช้ผูกใหม่ตามข้อข้างบน ไม่ต้องอนุมัติเป็นบัญชีใหม่
- Provider ID หนึ่งบัญชีผูกได้กับผู้ใช้ Portal คนเดียว บทบาทยังมาจาก Portal
- Security Administrator ดูสถานะและ **ยกเลิกการผูก** ได้ที่หน้า **ตั้งค่าระบบ › ผู้ใช้และสิทธิ์**

## 5. ใช้งานและแก้ปัญหา

| อาการ | สาเหตุและวิธีแก้ |
|---|---|
| ไม่มีปุ่ม Provider ID | ยังไม่ติ๊กเปิดใช้ ตั้งค่าไม่ครบ หรือ `TOTP_ENCRYPTION_KEY` เปลี่ยน (ใส่ secret ทั้งสองใหม่) |
| "Provider ID ใช้งานไม่ได้ชั่วคราว" | เครื่อง Portal เรียก `moph.id.th` หรือ `provider.id.th` ไม่ได้ ใช้ชื่อผู้ใช้และรหัสผ่านแทน ดู log บรรทัด `Provider ID unavailable` (บอกรหัสเช่น `unreachable: ENOTFOUND`) แล้วตรวจข้อ 1 |
| MOPH ID ขึ้นว่า redirect_uri ไม่ถูกต้อง | ยังไม่ได้ลงทะเบียน Callback URL ในข้อ 2 หรือ `PORTAL_BASE_URL` ไม่ตรงกับที่ลงทะเบียน |
| "Provider ID ไม่ยืนยันตัวตน" | secret ไม่ตรง ใช้เกิน 10 นาที เปิดสองแท็บพร้อมกัน หรือบัญชีไม่มี Provider ID ให้กดปุ่มใหม่ ดู audit `auth.login_failed` |
| "ส่งคำขอเข้าใช้งานแล้ว" หรือ "ยังรอผู้ดูแลระบบอนุมัติ" | Security Administrator อนุมัติตามข้อ 4 (ถ้าเป็นผู้ใช้เดิม ให้ปฏิเสธแล้วผูกใหม่) |
| "ยังไม่ได้ลงทะเบียน MFA" หลังอนุมัติ | เปิดถาม MFA ของ Portal อยู่ ให้กด **รีเซ็ต MFA** ที่ผู้ใช้นั้น หรือปิดการถาม MFA |
| รหัส MFA ผิดหรือหมดเวลา (เมื่อเปิดถาม MFA) | ต้องกรอกภายใน 5 นาที ผิดต้องเริ่มใหม่ และนับรวมกับการล็อกบัญชี 5 ครั้ง |

ทุกการผูก ยกเลิก เปลี่ยนการตั้งค่า login สำเร็จและไม่สำเร็จ บันทึกใน audit log โดยไม่บันทึก secret, code, token หรือ `hash_cid`

## ปิดทันที

ในหน้าตั้งค่า เอาติ๊ก **เปิดใช้** ออกแล้วกด **บันทึก** ปุ่มบนหน้า login หายทันที การ login ด้วยชื่อผู้ใช้และรหัสผ่านใช้ได้ตามเดิม
ถ้าต้องการตัดฝั่งกระทรวงด้วย ให้ขอลบ Callback URL ของ Portal ออกจาก client MOPH ID (อย่าลบของระบบอื่น)
