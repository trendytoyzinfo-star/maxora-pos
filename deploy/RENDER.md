# Render FREE + Neon FREE — sirf TESTING ke liye

Limits: server 15 min idle par so jata hai (pehla khulna ~1 min), photos/logo restart par ud jate hain,
512 MB RAM (kabhi crash ho sakta hai). Real customers ke liye nahi.

## 1. Neon database (free, card nahi)
1. neon.tech -> Sign up (Google/GitHub).
2. Project banao: naam maxora, region AWS Singapore (India ke paas).
3. Dashboard -> "Connect" -> **Connection string** copy karo.
   - "Pooled connection" ka toggle **OFF** karo (direct wali chahiye).
   - Aisi dikhegi: postgresql://user:pass@ep-xxxx.ap-southeast-1.aws.neon.tech/neondb?sslmode=require
   - Is string ko kisi ko mat dikhana, chat me bhi nahi.

## 2. Render (free, card nahi)
1. render.com -> Sign up with GitHub (repo trendytoyzinfo-star/maxora-pos allow karo).
2. New -> **Blueprint** -> repo maxora-pos -> branch master.
3. Render DATABASE_URL puchega: Neon wali string paste karo.
4. Apply. Dono services build hongi (10-15 min).

## 3. Naam check
Agar Render ne naam me kuch jod diya (jaise maxora-api-test-x1y2), to:
- maxora-app-test ke Environment me BACKEND_URL = backend ki asli https URL, phir "Manual Deploy".
- maxora-api-test me CORS_ORIGIN aur PUBLIC_BASE_URL = web ki asli https URL.

## 4. Super Admin banao
Backend service -> **Shell** tab (free me na ho to batao):
  PLATFORM_SEED_EMAIL=tumhari@email.com PLATFORM_SEED_PASSWORD='NayaStrongPass' npx ts-node -r tsconfig-paths/register prisma/seed-platform.ts

## 5. Kholo
https://maxora-app-test.onrender.com
