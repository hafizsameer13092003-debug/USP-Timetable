# USP Timetable v2

## Files
- `index.html`, `style.css`, `script.js`: public timetable and notices.
- `admin.html`, `admin.css`, `admin.js`: private admin dashboard.
- `supabase.js`: Supabase project URL and publishable key.
- `supabase-setup.sql`: tables, Row Level Security policies and initial timetable.
- `assets/campus-background.jpg`: existing site background reused for the admin sign-in screen.

## Setup
1. In Supabase SQL Editor, run `supabase-setup.sql`.
2. In Authentication > Users, create your admin email/password.
3. Copy that user's UUID and run this SQL in SQL Editor:
   `insert into public.admins(user_id) values ('YOUR-AUTH-USER-UUID');`
4. Confirm `supabase.js` contains your project URL and publishable key. Do not add a `sb_secret_...` key or service-role key to this public repository.
5. Upload the contents of this folder to the root of your GitHub repository, preserving the `assets` folder.
6. Open `https://YOUR-GITHUB-USERNAME.github.io/USP-Timetable/` and use `/admin.html` for the admin login.

## Security
RLS remains enabled. Public visitors can read the timetable, announcements and instructions. Only authenticated user IDs listed in `public.admins` can insert, update or delete those records. The admin page is not secret by URL; database access is protected by Supabase Auth + RLS.

## Notes
- GitHub Pages hosts static files only; Supabase stores the editable data.
- The browser-side publishable key is expected to be public. Never expose a secret/service-role key.
- If you already created the earlier four tables with different columns, inspect them before running this setup. This script uses `create table if not exists`, so it will not retrofit incompatible existing tables. In that case back up existing data and adjust the schema first.
