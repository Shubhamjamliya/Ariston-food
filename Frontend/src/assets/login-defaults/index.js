// Backup login banners (the same files the restaurant app carries): shown until the admin images are known, and
// whenever the list in Admin > Login Pages is empty.
import restaurant1 from "./restaurant/banner-1.webp"
import restaurant2 from "./restaurant/banner-2.webp"
import restaurant3 from "./restaurant/banner-3.webp"
import restaurant4 from "./restaurant/banner-4.webp"

const toSlides = (appType, urls) => urls.map((imageUrl, i) => ({ _id: `default-${appType}-${i + 1}`, imageUrl }))

const DEFAULT_LOGIN_SLIDES = {
  restaurant: toSlides("restaurant", [restaurant1, restaurant2, restaurant3, restaurant4]),
}

export default DEFAULT_LOGIN_SLIDES
