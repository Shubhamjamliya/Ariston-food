# Ariston Cafe — Complete Product Overview

**Ariston Cafe** (*Ariston The Oasis*) is a full-stack food ordering, table-dining, restaurant POS/billing, delivery logistics, and operations platform. It is architected to run in **`single_vendor`** mode (currently active for Ariston Cafe) as well as **`marketplace`** mode via environment and backend business-settings toggles.

---

## 1. Platform Architecture & Applications

| Workspace | Package / App Name | Stack | Purpose |
| :--- | :--- | :--- | :--- |
| **`Backend/`** | `ariston-backend` (`1.0.0`) | Node.js (ESM), Express `^4.19.2`, Mongoose `^8.4.1`, Socket.IO, BullMQ, Firebase Admin | REST API (`/api/v1`), MongoDB persistence, auth/OTP, pricing & GST rules, order state machine, realtime events, uploads |
| **`Frontend/`** | `ariston-frontend` (`1.0.0`) | React, Vite, Tailwind CSS v4, Framer Motion, MUI/Radix UI, jsPDF, Axios | Unified web app hosting **Customer Storefront**, **Restaurant Portal & POS**, **Delivery Web Portal**, and **Admin Dashboard** |
| **`mobile-user/`** | `Ariston Cafe` (`com.user.aristoncafe`) | Expo `~58.0.19`, React Native, Expo Router, Reanimated, `expo-image`, `react-native-maps` | Native Android customer app for ordering, dining, cart, payments, and live order tracking |
| **`mobile-delivery/`** | `Ariston Delivery Partner` (`com.delivery.aristonrider`) | Expo `~58.0.19`, React Native, `expo-location`, `expo-task-manager`, `react-native-maps` | Native Android rider app for order acceptance, navigation, OTP verification, cash/wallet tracking, and ID card |
| **`mobile-restaurant/`** | Restaurant mobile workspace | Expo / React Native | Mobile restaurant companion workspace |
| **`releases/`** | Signed Android APKs | Gradle release builds | Outputs `Ariston Cafe-User-1.0.0.apk` and `Ariston Cafe-Delivery-1.0.0.apk` |

---

## 2. User Roles & Core Features

### A. Customer App (Web `Frontend` & `mobile-user`)
- **Discovery & Home Experience:**
  - Location/zone detection via Google Maps + MongoDB `2dsphere` geospatial queries.
  - Branded home header (`BrandBannerLogo`, rotating dish showcase, dynamic `bannerPrimary` theme color, and admin-managed fest banners).
  - Quick discovery tabs: **Veg Mode** toggle, **Under ₹250**, **Offers**, **Gourmet**, **Collections**, **Categories**, **Combo Offers**, and **Reorder**.
  - **Voice Search** (`expo-speech-recognition` on mobile, Web Speech API on web) and live search results.
- **Dining & Takeaway:**
  - **Dining** discovery (`DiningCategory`, `DiningExplore50`, `DiningExploreNear`, `Coffee`), restaurant dining details, and **Table Booking** (`TableBooking`, `TableBookingConfirmation`, `MyBookings`).
  - **Takeaway** self-pickup ordering mode (when enabled).
- **Cart & Reorder:**
  - Unified `CartContext` with optimistic UI updates, server-backed DB cart (`food_carts`), and **guest-to-authenticated cart sync** on login (`syncGuestCartToServer`).
  - Floating **Sticky Cart Card** (on Home/Search) and **Add-to-Cart fly animation** pill (on Menu/Under-250).
  - **Reorder** resolves live menu images and validates live availability, displaying explicit error popups when an item has been removed or marked unavailable by the restaurant.
- **Checkout, Payments & Order Tracking:**
  - Saved addresses (`SelectAddress`, `AddressSelectorPage`), coupon application, BOGO free-item handling, wallet balance, **Razorpay** online checkout, and **Cash on Delivery (COD)**.
  - Live **Order Tracking** (`OrderTracking` + `OrderTrackingCard`) with Google Maps route updates, delivery partner details, and `OrderInvoice`.
  - User profile, favorites, wallet, notifications inbox, and support tickets.

### B. Restaurant Panel & POS (Web `Frontend`)
- **Live Order Management (`DesktopOrders`, `OrdersMain`, `OrderDetails`):**
  - Real-time new-order alerts with sound notifications (`alert.mp3`, `restaurant_alert.mp3`) and Socket.IO updates.
  - Accept/reject workflows with prep-time stepper, status progression (`preparing`, `ready_for_pickup`, takeaway OTP handling), and resend delivery notification.
- **Thermal KOT & Tax Invoice Printing / PDF Saving (`thermalBillPrinter.js`, `PrinterConfigModal.jsx`):**
  - Supports **ESC/POS** direct hardware printing (WebUSB / WebSerial), **80mm/58mm browser iframe printing**, and **continuous-roll PDF generation** (`jsPDF`) saved either to a chosen local directory (File System Access API / local bridge) or browser download.
  - **Kitchen KOT (`style: 'kot'`):** Prints `KOT - #`, order type, table/order number, item names, special notes, and quantities.
  - **Customer Bill (`style: 'bill'`):** Formatted as **ARISTON THE OASIS — TAX INVOICE** (`GOLD HUB BRANCH · KALABURAGI`) with `Bill No: ATO-xxxxxx`, date, customer details, itemized `Qty` & `Amount`, **Subtotal**, **GST (5%)**, **Delivery Charge**, **Grand Total**, payment status badge (`PAID · UPI`, etc.), and footer.
  - **Non-overwriting Filenames:** Saved PDFs use the order's unique `foodId` (e.g., `Bill-FOD-1725810.pdf` / `KOT-Bill-FOD-1725810-KOT1.pdf`) so bills never overwrite each other.
- **Menu, Inventory & Finance:**
  - Create/edit dishes (`ItemDetailsPage`), variants, add-ons, categories, availability schedules (`HubMenu`), BOGO offers, and outlet/owner KYC & GST details (`EditOwner`, `Onboarding`).
  - Earnings, payouts, and invoices/tax summaries (`DesktopEarnings`, `HubFinance`).

### C. Delivery Partner App (`mobile-delivery` & Web `DeliveryV2`)
- **Shift & Order Dispatch:** Online/offline availability, incoming order modal (`NewOrderModal`) with accept/reject and pickup/drop workflow.
- **Navigation & Verification:** Live GPS tracking (`LocationDisclosureHost`), Google Maps route guidance, pickup/drop OTP verification, and customer/restaurant contact.
- **Earnings, Cash & Profile:** Wallet/earnings history (`HistoryV2`), COD cash-limit tracking & deposits, withdrawal requests, digital **Delivery Partner ID Card** (`ShowIdCardV2`), vehicle details, and support tickets.

### D. Admin Dashboard (Web `Frontend`)
- **Operations & Approvals:** Restaurant & delivery partner onboarding/joining requests, live order monitoring, dining reservations, and sub-admin role permissions (`subAdminPermissions`).
- **Catalog, Pricing & Promotions:** Categories, food items, pricing rules & markups (`PricingManagement`), **BOGO Offers**, **Combo Offers**, coupons, hero/dining/under-250 banners, explore icons, and landing page settings.
- **Finance & Configuration:** Zone setup, commission rules, restaurant/delivery withdrawals, **Fee & GST Rate Settings** (`FoodFeeSettings`), **Tax Reports**, notification broadcasts, and **Business Settings** (company name, theme colors, logos, favicon).

---

## 3. Key Backend Integrations & Infrastructure

- **Authentication & OTP (`Backend/src/core/otp/otp.service.js`):**
  - JWT access & refresh tokens (`jsonwebtoken`) + role-based route guards.
  - **NinzaSMS** (`NINZA_SMS_ENABLED=true`, primary live OTP provider via `ninzasms.in.net/auth/send_sms.php` with TLS-fallback handling).
  - Legacy **MSG91** and **SMS India Hub** providers retained in code and disabled via `MSG91_ENABLED=false` and `SMS_HUB_ENABLED=false`.
- **Payments:** Razorpay order creation, signature verification, webhook handling, and refund tracking, alongside COD and internal user/restaurant/delivery wallets.
- **Media & Uploads (`Backend/src/services/storage.service.js`):**
  - Sharp-based image optimization to `.webp` stored in `UPLOAD_PATH` (`/var/www/uploads` in production) and served via nginx `/uploads/`.
  - Local development supports `UPLOAD_REMOTE_ORIGIN=https://aristontheoasis.com` so local uploads proxy directly to the live server's `/api/v1/uploads/internal` endpoint.
- **Realtime & Queues:**
  - Socket.IO for live order status, kitchen alerts, and rider tracking.
  - Optional Redis + BullMQ workers (`worker:otp`, `worker:notification`, `worker:order`, `worker:tracking`, `worker:payment`) controlled by `REDIS_ENABLED` and `BULLMQ_ENABLED`.
  - Firebase Admin SDK + FCM push notifications and Realtime Database support.

---

## 4. Branding & Visual Identity

- **Customer App (`Ariston Cafe`):** Crimson/maroon arch emblem (`#850D22`) featuring a stylized `"A"`, steaming coffee cup, and champagne-gold oasis palm frond (`Frontend/public/logo.webp`, `mobile-user/assets/icon.png`).
- **Delivery Partner App (`Ariston Delivery Partner`):** Royal navy shield emblem (`#15498B`) featuring a gold `"A"` and white delivery scooter (`Frontend/public/delivery-logo.webp`, `mobile-delivery/assets/icon.png`).

---

## 5. Build & Verification Commands

- **Backend:** `cd Backend && npm start` (or `npm run dev` with `nodemon`)
- **Web (`Frontend`):** `cd Frontend && npm run build` (outputs production bundle to `Frontend/dist/`)
- **Mobile APKs (run sequentially due to Gradle memory):**
  - Delivery APK: `cd mobile-delivery; npm run build:apk` → `releases/Ariston Cafe-Delivery-1.0.0.apk`
  - User APK: `cd mobile-user; npm run build:apk` → `releases/Ariston Cafe-User-1.0.0.apk`
