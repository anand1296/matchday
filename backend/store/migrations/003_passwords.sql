-- Passwords replace date of birth as the sign-in secret. Accounts made before this have no hash;
-- they set one the first time they sign in (proving it is them with their date of birth, once).
ALTER TABLE users ADD COLUMN password_hash text NOT NULL DEFAULT '';
