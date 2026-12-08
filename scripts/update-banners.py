import os
from PIL import Image, ImageDraw, ImageFont

FONT_DIR = r'd:\food-project\scripts\fonts'
BOLD = os.path.join(FONT_DIR, 'Poppins-Bold.ttf')
EXTRA = os.path.join(FONT_DIR, 'Poppins-ExtraBold.ttf')
BLACK = os.path.join(FONT_DIR, 'Poppins-Black.ttf')

DOWNLOADS_ROOT = r'C:\Users\prathmesh\Downloads\Ariston-Food\Ariston Login Banners'
USER_DOWN = os.path.join(DOWNLOADS_ROOT, 'User login banners')
DEL_DOWN = os.path.join(DOWNLOADS_ROOT, 'Delivery login banners')
REST_DOWN = os.path.join(DOWNLOADS_ROOT, 'Restaurant login banners')

USER_DEST = r'd:\food-project\mobile-user\src\assets\login-defaults'
DEL_DEST = r'd:\food-project\mobile-delivery\src\assets\login-defaults'
REST_DEST = r'd:\food-project\mobile-restaurant\src\assets\login-defaults'

for p in [USER_DEST, DEL_DEST, REST_DEST]:
    os.makedirs(p, exist_ok=True)

# ====================================================
# 1. USER BANNERS
# ====================================================
print("Updating User Banners...")

def patch_user_ribbon(im):
    # Ribbon Foodie text is around x: 370..710, y: 550..650, angle ~ 7.4 deg
    draw = ImageDraw.Draw(im)
    draw.polygon([(340, 560), (740, 508), (740, 630), (340, 680)], fill=(226, 35, 56, 255))
    
    txt_im = Image.new('RGBA', (480, 130), (0, 0, 0, 0))
    td = ImageDraw.Draw(txt_im)
    f_ribbon = ImageFont.truetype(EXTRA, 58)
    td.text((240, 65), 'Ariston Cafe', font=f_ribbon, fill=(255, 245, 230, 255), anchor='mm')
    rot = txt_im.rotate(7.4, resample=Image.BICUBIC, expand=True)
    im.paste(rot, (275, 520), rot)
    return im

# User 1: Favourite Food App
u1_src = os.path.join(USER_DOWN, 'WhatsApp Image 2026-11-26 at 12.54.49.jpeg')
u1 = Image.open(u1_src).convert('RGBA')
u1 = patch_user_ribbon(u1)

# Bag gradient interpolation:
for y in range(975, 1080):
    c_l = u1.getpixel((390, y))[:3]
    c_r = u1.getpixel((685, y))[:3]
    for x in range(395, 680):
        t = (x - 395) / 285.0
        r = int(c_l[0] * (1 - t) + c_r[0] * t)
        g = int(c_l[1] * (1 - t) + c_r[1] * t)
        b = int(c_l[2] * (1 - t) + c_r[2] * t)
        u1.putpixel((x, y), (r, g, b, 255))

d_bag = ImageDraw.Draw(u1)
f_bag = ImageFont.truetype(BOLD, 46)
d_bag.text((540, 1030), 'Ariston Cafe', font=f_bag, fill=(92, 64, 51, 255), anchor='mm')

u1_rgb = u1.convert('RGB')
u1_rgb.save(os.path.join(USER_DEST, 'banner-1.webp'), 'WEBP', quality=95)
u1_rgb.save(os.path.join(USER_DOWN, '1-favourite-food.webp'), 'WEBP', quality=95)

# User 2: Hot & Fresh in 30 mins
u2_src = os.path.join(USER_DOWN, 'WhatsApp Image 2026-11-26 at 12.54.49 (1).jpeg')
u2 = Image.open(u2_src).convert('RGBA')
d2 = ImageDraw.Draw(u2)
d2.rectangle([(185, 845), (215, 875)], fill=(217, 30, 54, 255))
f_a = ImageFont.truetype(BOLD, 22)
d2.text((200, 858), 'A', font=f_a, fill=(255, 255, 255, 255), anchor='mm')
u2_rgb = u2.convert('RGB')
u2_rgb.save(os.path.join(USER_DEST, 'banner-2.webp'), 'WEBP', quality=95)
u2_rgb.save(os.path.join(USER_DOWN, '2-hot-and-fresh.webp'), 'WEBP', quality=95)

# User 3: Biryani, Pizza...
u3_src = os.path.join(USER_DOWN, 'WhatsApp Image 2026-11-26 at 12.54.49 (2).jpeg')
u3 = Image.open(u3_src).convert('RGBA')
u3 = patch_user_ribbon(u3)
d3 = ImageDraw.Draw(u3)
d3.rectangle([(135, 980), (165, 1010)], fill=(217, 30, 54, 255))
d3.text((150, 995), 'A', font=f_a, fill=(255, 255, 255, 255), anchor='mm')
u3_rgb = u3.convert('RGB')
u3_rgb.save(os.path.join(USER_DEST, 'banner-3.webp'), 'WEBP', quality=95)
u3_rgb.save(os.path.join(USER_DOWN, '3-everything-you-crave.webp'), 'WEBP', quality=95)

# User 4: Smooth orders...
u4_src = os.path.join(USER_DOWN, 'WhatsApp Image 2026-11-26 at 12.54.49 (3).jpeg')
u4 = Image.open(u4_src).convert('RGBA')
u4 = patch_user_ribbon(u4)
d4 = ImageDraw.Draw(u4)
d4.rectangle([(820, 755), (855, 785)], fill=(217, 30, 54, 255))
d4.text((838, 770), 'A', font=f_a, fill=(255, 255, 255, 255), anchor='mm')
u4_rgb = u4.convert('RGB')
u4_rgb.save(os.path.join(USER_DEST, 'banner-4.webp'), 'WEBP', quality=95)
u4_rgb.save(os.path.join(USER_DOWN, '4-smooth-orders.webp'), 'WEBP', quality=95)

print("User Banners done.")

# ====================================================
# 2. DELIVERY BANNERS
# ====================================================
print("Updating Delivery Banners...")

# Read from clean original in mobile-delivery
DEL_ORIG_DIR = r'd:\food-project\mobile-delivery\src\assets\login-defaults'

# Delivery 1: Ride with Ariston Rider
d1 = Image.open(os.path.join(DEL_ORIG_DIR, 'banner-1.webp')).convert('RGBA')
draw_d1 = ImageDraw.Draw(d1)
# 1. Logo
draw_d1.rectangle([(60, 130), (235, 205)], fill=(20, 20, 20, 255))
f_logo = ImageFont.truetype(BOLD, 28)
draw_d1.text((65, 178), 'Ariston Rider', font=f_logo, fill=(255, 255, 255, 255), anchor='lm')

# 2. Headline
draw_d1.rectangle([(70, 245), (840, 350)], fill=(20, 20, 20, 255))
f_head = ImageFont.truetype(BLACK, 62)
draw_d1.text((75, 298), 'Ride with Ariston Rider.', font=f_head, fill=(255, 255, 255, 255), anchor='lm')

d1_rgb = d1.convert('RGB')
d1_rgb.save(os.path.join(DEL_DEST, 'banner-1.webp'), 'WEBP', quality=95)
d1_rgb.save(os.path.join(DEL_DOWN, '1-ride-and-earn.webp'), 'WEBP', quality=95)

# Delivery 2: Weekly payouts (bg: 157, 17, 62)
d2 = Image.open(os.path.join(DEL_ORIG_DIR, 'banner-2.webp')).convert('RGBA')
draw_d2 = ImageDraw.Draw(d2)
draw_d2.rectangle([(60, 125), (235, 205)], fill=(157, 17, 62, 255))
draw_d2.text((65, 178), 'Ariston Rider', font=f_logo, fill=(255, 255, 255, 255), anchor='lm')
d2_rgb = d2.convert('RGB')
d2_rgb.save(os.path.join(DEL_DEST, 'banner-2.webp'), 'WEBP', quality=95)
d2_rgb.save(os.path.join(DEL_DOWN, '2-weekly-payouts.webp'), 'WEBP', quality=95)

# Delivery 3: Flexible hours (bg: 255, 213, 82)
d3 = Image.open(os.path.join(DEL_ORIG_DIR, 'banner-3.webp')).convert('RGBA')
draw_d3 = ImageDraw.Draw(d3)
draw_d3.rectangle([(60, 125), (235, 205)], fill=(255, 213, 82, 255))
draw_d3.text((65, 178), 'Ariston Rider', font=f_logo, fill=(25, 25, 25, 255), anchor='lm')
d3_rgb = d3.convert('RGB')
d3_rgb.save(os.path.join(DEL_DEST, 'banner-3.webp'), 'WEBP', quality=95)
d3_rgb.save(os.path.join(DEL_DOWN, '3-flexible-hours.webp'), 'WEBP', quality=95)

# Delivery 4: Safety support (bg: 227, 51, 72)
d4 = Image.open(os.path.join(DEL_ORIG_DIR, 'banner-4.webp')).convert('RGBA')
draw_d4 = ImageDraw.Draw(d4)
draw_d4.rectangle([(60, 125), (235, 205)], fill=(227, 51, 72, 255))
draw_d4.text((65, 178), 'Ariston Rider', font=f_logo, fill=(255, 255, 255, 255), anchor='lm')
d4_rgb = d4.convert('RGB')
d4_rgb.save(os.path.join(DEL_DEST, 'banner-4.webp'), 'WEBP', quality=95)
d4_rgb.save(os.path.join(DEL_DOWN, '4-safety-support.webp'), 'WEBP', quality=95)

print("Delivery Banners done.")

# ====================================================
# 3. RESTAURANT BANNERS
# ====================================================
print("Updating Restaurant Banners...")

REST_ORIG_DIR = r'd:\food-project\mobile-restaurant\src\assets\login-defaults'

# Rest 1: Grow with Ariston Restaurant (bg: 89, 1, 24)
r1 = Image.open(os.path.join(REST_ORIG_DIR, 'banner-1.webp')).convert('RGBA')
draw_r1 = ImageDraw.Draw(r1)
draw_r1.rectangle([(60, 125), (235, 205)], fill=(89, 1, 24, 255))
draw_r1.text((65, 178), 'Ariston', font=f_logo, fill=(255, 255, 255, 255), anchor='lm')

# Headline 'Foodie' in yellow at x: 76..330, y: 336..391
draw_r1.rectangle([(70, 330), (370, 400)], fill=(83, 2, 25, 255))
f_rest_head = ImageFont.truetype(EXTRA, 64)
draw_r1.text((75, 368), 'Ariston', font=f_rest_head, fill=(245, 185, 43, 255), anchor='lm')

r1_rgb = r1.convert('RGB')
r1_rgb.save(os.path.join(REST_DEST, 'banner-1.webp'), 'WEBP', quality=95)
r1_rgb.save(os.path.join(REST_DOWN, '1-grow-with-foodie.webp'), 'WEBP', quality=95)

# Rest 2: More orders (bg: 255, 213, 82)
r2 = Image.open(os.path.join(REST_ORIG_DIR, 'banner-2.webp')).convert('RGBA')
draw_r2 = ImageDraw.Draw(r2)
draw_r2.rectangle([(60, 125), (235, 205)], fill=(255, 213, 82, 255))
draw_r2.text((65, 178), 'Ariston', font=f_logo, fill=(25, 25, 25, 255), anchor='lm')
r2_rgb = r2.convert('RGB')
r2_rgb.save(os.path.join(REST_DEST, 'banner-2.webp'), 'WEBP', quality=95)
r2_rgb.save(os.path.join(REST_DOWN, '2-more-orders.webp'), 'WEBP', quality=95)

# Rest 3: Manage in one app (bg: 20, 20, 20)
r3 = Image.open(os.path.join(REST_ORIG_DIR, 'banner-3.webp')).convert('RGBA')
draw_r3 = ImageDraw.Draw(r3)
draw_r3.rectangle([(60, 125), (235, 205)], fill=(20, 20, 20, 255))
draw_r3.text((65, 178), 'Ariston', font=f_logo, fill=(255, 255, 255, 255), anchor='lm')
r3_rgb = r3.convert('RGB')
r3_rgb.save(os.path.join(REST_DEST, 'banner-3.webp'), 'WEBP', quality=95)
r3_rgb.save(os.path.join(REST_DOWN, '3-manage-in-one-app.webp'), 'WEBP', quality=95)

# Rest 4: Fast settlements (bg: 157, 17, 62)
r4 = Image.open(os.path.join(REST_ORIG_DIR, 'banner-4.webp')).convert('RGBA')
draw_r4 = ImageDraw.Draw(r4)
draw_r4.rectangle([(60, 125), (235, 205)], fill=(157, 17, 62, 255))
draw_r4.text((65, 178), 'Ariston', font=f_logo, fill=(255, 255, 255, 255), anchor='lm')
r4_rgb = r4.convert('RGB')
r4_rgb.save(os.path.join(REST_DEST, 'banner-4.webp'), 'WEBP', quality=95)
r4_rgb.save(os.path.join(REST_DOWN, '4-fast-settlements.webp'), 'WEBP', quality=95)

print("All 12 banners generated and saved to both Downloads and App assets!")
