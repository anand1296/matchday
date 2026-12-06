-- Who may create tournaments. `superadmin` runs the site (set from SUPERADMIN_USERNAME, never via the API),
-- `admin` can create tournaments, `user` can join and view.
ALTER TABLE users
    ADD COLUMN role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin', 'superadmin'));
