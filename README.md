# Noisecore

Premium audio store inspired by the muses and gods of Greek myth: Orpheus, Apollo, Hermes and Euterpe.
A demo e-commerce website built with HTML, Tailwind CSS, vanilla JavaScript and Supabase.

## Features

- Product catalog with category filters, search and Quick View
- Cart that is saved per account (or in the browser for guests) with a simulated checkout
- Sign up / sign in with Supabase Auth, profile and order history
- Wishlist, product reviews and star ratings
- Membership plans (Audio Free, Audio Pro, Audiophile) with member discounts at checkout
- Newsletter sign-up and contact form
- Interactive noise-cancelling demo generated live in the browser

> Demo store: no real payment is processed.

## Tech

| Part | Used |
|---|---|
| UI | HTML, Tailwind CSS (CDN), Remix Icon |
| Logic | Vanilla JavaScript (`js/`) |
| Database + Auth | Supabase (PostgreSQL with Row Level Security) |
| Hosting | GitHub Pages |

## Project structure

```
index.html              the website
js/config.js            Supabase project URL + publishable key (public)
js/app.js               cart, auth, modals, reviews, wishlist, membership, forms
js/productInteraction.js search, quick view and cart buttons
js/membershipToggle.js  monthly / annual price toggle
js/program.js           mobile menu
js/logoScroll.js        footer logo scroll to top
supabase/schema.sql     tables, Row Level Security policies, functions and product data
```

## Run your own copy

1. Create a project on [Supabase](https://supabase.com).
2. Open **SQL Editor**, paste the contents of `supabase/schema.sql` and press **Run**.
3. In **Project Settings → API Keys**, copy the project URL and the **publishable** key into `js/config.js`.
4. Open `index.html` through any static server, for example `python3 -m http.server`.

Only the publishable key belongs in the website. Never commit the `service_role` / secret key or the database password.

## Security

Every table has Row Level Security enabled:

- Users can only read and change their own cart, wishlist, membership, profile and orders.
- Reviews are public to read, but each user can only edit or delete their own.
- Orders are created by the `place_order()` database function, which takes prices from the `products` table, so prices cannot be changed from the browser.
- Newsletter and contact submissions can be sent by anyone but cannot be read from the website.
