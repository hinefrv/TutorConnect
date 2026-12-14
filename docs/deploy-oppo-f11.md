# Hướng dẫn Deploy TutorConnect lên OPPO F11 + Domain `suachua.cv` + Resend OTP + CI/CD

> **Lưu ý tên miền:** Hướng dẫn sử dụng tên miền `suachua.cv` theo tài khoản Ola.cv của bạn. Nếu bạn sử dụng tên miền khác (ví dụ `suachua.tv`), chỉ cần thay đúng tên miền đó ở các biến môi trường bên dưới.

---

## Kiến trúc vận hành trên OPPO F11 (6GB RAM, ARM64, không cần root)

- **Termux (cài từ F-Droid — KHÔNG cài bản Google Play):** chạy native **PostgreSQL**, **Redis**, **Caddy**, **cloudflared** (nhanh, tiết kiệm RAM).
- **proot-distro Ubuntu (`linux-arm64`):** chạy **Node.js 22 + PM2** cho `apps/api` (`:3001`) và `apps/web` (`:3000`) để tránh lỗi thiếu binary `android-arm64` của Next.js 16 / Tailwind v4 / Prisma 7 / bcrypt.
- **Caddy (`:8080`) + Cloudflare Tunnel:** gom `/api/*`, `/uploads/*`, `/socket.io/*` và giao diện web vào chung 1 origin `https://suachua.cv` (có sẵn HTTPS miễn phí, không cần mở port router, cookie `sameSite: 'strict'` hoạt động chuẩn).

---

## Bước 1: Chuyển DNS `suachua.cv` sang Cloudflare (miễn phí)

1. Tạo tài khoản tại [Cloudflare](https://dash.cloudflare.com) → chọn **Add a domain** → nhập `suachua.cv` → chọn gói **Free**.
2. Cloudflare sẽ cấp 2 **Nameservers** (ví dụ `xxx.ns.cloudflare.com`, `yyy.ns.cloudflare.com`).
3. Quay lại trang **Ola.cv** → bấm dấu `⋮` ở dòng `suachua.cv` → **Change Nameservers** → dán 2 nameserver của Cloudflare và lưu.
4. Chờ 5–15 phút đến khi Cloudflare báo trạng thái **Active**.

---

## Bước 2: Kích hoạt gửi mail OTP thật qua Resend

1. Đăng ký tài khoản miễn phí tại [Resend](https://resend.com) (3.000 email/tháng).
2. Vào **Domains → Add Domain** → nhập `suachua.cv` (chọn region `ap-northeast-1` gần Việt Nam).
3. Resend sẽ hiển thị các bản ghi DNS (`DKIM`, `SPF`, `MX`) — hoặc bấm nút **Automatic Cloudflare Setup** để đồng bộ tự động vào Cloudflare DNS.
4. Khi trạng thái domain trên Resend chuyển sang **Verified**, vào **API Keys → Create API Key** (quyền `Sending access`), copy mã `re_...`.
5. Trong file `apps/api/.env` trên server production, cấu hình:
   ```env
   EMAIL_DEV_MODE="false"
   RESEND_API_KEY="re_your_real_api_key"
   EMAIL_FROM="TutorConnect <no-reply@suachua.cv>"
   ```

---

## Bước 3: Cài đặt dịch vụ nền trên OPPO F11 (Termux native)

1. Gỡ bản Termux từ Google Play (nếu có), tải và cài **Termux** từ [F-Droid](https://f-droid.org/packages/com.termux/).
2. Vào **Cài đặt điện thoại → Pin → Quản lý pin ứng dụng → Termux**: bật **Cho phép chạy ngầm** và **Không tối ưu hóa pin** để ColorOS không tự tắt server.
3. Mở Termux và chạy:
   ```bash
   termux-wake-lock
   pkg update && pkg upgrade -y
   pkg install -y postgresql redis caddy cloudflared proot-distro openssh git curl
   ```

### 3.1. Khởi tạo PostgreSQL & Redis (chạy ngay trên điện thoại)
```bash
# Khởi tạo PostgreSQL
mkdir -p "$PREFIX/var/lib/postgresql"
initdb "$PREFIX/var/lib/postgresql"
pg_ctl -D "$PREFIX/var/lib/postgresql" -l "$HOME/postgres.log" start

# Tạo user và database (đổi mật khẩu mạnh hơn khi chạy thật)
psql postgres -c "CREATE USER tutor_user WITH PASSWORD 'THAY_MAT_KHAU_DB_MANH';"
psql postgres -c "CREATE DATABASE tutor_booking OWNER tutor_user;"

# Chạy Redis ở chế độ daemon
redis-server --daemonize yes --bind 127.0.0.1
```

### 3.2. Mở SSH trên Termux (để thao tác từ máy tính & cho GitHub Actions CD)
```bash
passwd   # Đặt mật khẩu cho Termux user
sshd     # SSH mặc định chạy ở port 8022
whoami   # Ghi nhớ username (ví dụ u0_a234)
```

---

## Bước 4: Cài Node.js 22 + PM2 & Clone dự án trong Ubuntu (`proot-distro`)

Trong Termux, chạy:
```bash
proot-distro install ubuntu
proot-distro login ubuntu
```

Bên trong Ubuntu (`root@localhost`), chạy:
```bash
apt update && apt install -y curl git build-essential python3 ca-certificates
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs
npm install -g pm2

# Clone dự án (đổi URL nếu repo private thì dùng SSH key)
git clone https://github.com/hinefrv/TutorConnect.git /root/TutorConnect
cd /root/TutorConnect
```

### 4.1. Tạo file biến môi trường production

**1) `apps/api/.env`:**
```env
NODE_ENV=production
PORT=3001
WEB_ORIGIN="https://suachua.cv,https://www.suachua.cv"
API_PUBLIC_URL="https://suachua.cv"

DATABASE_URL="postgresql://tutor_user:THAY_MAT_KHAU_DB_MANH@127.0.0.1:5432/tutor_booking?schema=public"
REDIS_URL="redis://127.0.0.1:6379"

# Tạo chuỗi ngẫu nhiên bằng lệnh: openssl rand -hex 32
JWT_ACCESS_SECRET="THAY_CHUOI_NGAU_NHIEN_64_KY_TU_1"
JWT_REFRESH_SECRET="THAY_CHUOI_NGAU_NHIEN_64_KY_TU_2"
JWT_ACCESS_TTL="15m"
JWT_REFRESH_TTL="7d"

EMAIL_DEV_MODE="false"
RESEND_API_KEY="re_xxxxxxxxx"
EMAIL_FROM="TutorConnect <no-reply@suachua.cv>"

ADMIN_EMAIL="admin@suachua.cv"
# Production bắt buộc >= 16 ký tự
ADMIN_PASSWORD="ThayMatKhauAdminRatManh@2026"
ADMIN_FULL_NAME="Quản trị viên TutorConnect"
ADMIN_PHONE=""
```

**2) `apps/web/.env.production.local`:**
```env
NEXT_PUBLIC_API_URL="https://suachua.cv/api/v1"
```

### 4.2. Chạy deploy lần đầu & tạo tài khoản Admin
```bash
chmod +x scripts/deploy-phone.sh
bash scripts/deploy-phone.sh

# Tạo tài khoản Admin lần đầu
npm --workspace apps/api run seed:admin
```

---

## Bước 5: Chạy Caddy + Cloudflare Tunnel nối ra `https://suachua.cv`

Thoát ra lại Termux gốc (`exit`), sau đó chạy Caddy dùng file `deploy/Caddyfile` trong repo:
```bash
caddy start --config "$PREFIX/var/lib/proot-distro/installed-rootfs/ubuntu/root/TutorConnect/deploy/Caddyfile"
```

Tiếp theo thiết lập **Cloudflare Tunnel**:
1. Vào **Cloudflare Zero Trust Dashboard → Networks → Tunnels → Create a tunnel → Cloudflared**.
2. Đặt tên tunnel (ví dụ `oppo-f11-tutorconnect`) → copy **Tunnel Token** (`eyJ...`).
3. Trong mục **Public Hostnames**, thêm 2 rule:
   - Hostname: `suachua.cv` → Service: `HTTP` → URL: `127.0.0.1:8080`
   - Hostname: `www.suachua.cv` → Service: `HTTP` → URL: `127.0.0.1:8080`
4. (Tùy chọn cho CD qua SSH) Thêm thêm 1 Public Hostname:
   - Hostname: `ssh.suachua.cv` → Service: `SSH` → URL: `127.0.0.1:8022`
5. Chạy tunnel trên Termux:
   ```bash
   cloudflared tunnel run --token "<CLOUDFLARE_TUNNEL_TOKEN>" &
   ```
6. Mở trình duyệt truy cập **`https://suachua.cv`** và kiểm tra `https://suachua.cv/api/v1/health`.

---

## Bước 6: Kích hoạt CI/CD trên GitHub Actions

Repo đã có sẵn 2 workflow:
- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml): Tự động chạy Lint, Typecheck, Jest tests và Build khi push hoặc tạo PR.
- [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml): Tự động kiểm thử xong rồi SSH vào OPPO F11 chạy `scripts/deploy-phone.sh` mỗi khi merge/push vào `main`.

### Cấu hình GitHub Secrets (Settings → Secrets and variables → Actions)
1. Trên máy tính hoặc Termux, tạo cặp SSH key:
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/tutorconnect_deploy -N ""
   ```
   Thêm nội dung `.pub` vào `~/.ssh/authorized_keys` trên Termux (OPPO F11).
2. Trên Termux, tạo script cầu nối `~/deploy-tutorconnect.sh` để SSH vào Termux tự gọi `deploy-phone.sh` trong Ubuntu:
   ```bash
   cat << 'EOF' > ~/deploy-tutorconnect.sh
   #!/data/data/com.termux/files/usr/bin/bash
   set -euo pipefail
   proot-distro login ubuntu -- bash -lc "cd /root/TutorConnect && bash scripts/deploy-phone.sh"
   EOF
   chmod +x ~/deploy-tutorconnect.sh
   ```
3. Thêm các **Repository Secrets** trên GitHub:
   - `DEPLOY_HOST`: `ssh.suachua.cv` (nếu dùng Cloudflare SSH Tunnel) hoặc IP Tailscale của OPPO F11.
   - `DEPLOY_PORT`: `8022`
   - `DEPLOY_USER`: username của Termux (kết quả lệnh `whoami`).
   - `DEPLOY_SSH_KEY`: toàn bộ nội dung private key `~/.ssh/tutorconnect_deploy`.
   - `DEPLOY_PATH`: `~` (workflow `.github/workflows/deploy.yml` tự động phát hiện và gọi `~/deploy-tutorconnect.sh` nếu có).
4. Nếu dùng Cloudflare SSH Tunnel (`ssh.suachua.cv`), vào tab **Variables** thêm:
   - `USE_CLOUDFLARED_SSH` = `true`

---

## Lưu ý bảo vệ phần cứng khi chạy điện thoại 24/7
- Không để pin 100% quá nóng liên tục; nếu có ổ cắm hẹn giờ (smart plug) hoặc sạc chậm 5V/1A, đặt ở nơi thoáng mát và tháo ốp lưng để tản nhiệt.
- Sao lưu PostgreSQL định kỳ mỗi ngày bằng cron trên Termux (`pg_dump tutor_booking > backup.sql`).
