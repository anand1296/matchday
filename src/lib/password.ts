/** Password hashing for demo (local) mode, in the same "scheme$iterations$salt$key" shape the server uses. */
const SCHEME = "pbkdf2-sha256";
// Demo mode keeps data in this browser only, so a lighter work factor keeps sign-in snappy.
// The count is stored in the hash; the real server uses 600,000.
const ITERATIONS = 100_000;

const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=+$/, "");
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function derive(password: string, salt: Uint8Array, iterations: number, bytes = 32): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, key, bytes * 8);
  return new Uint8Array(bits);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `${SCHEME}$${ITERATIONS}$${b64(salt)}$${b64(await derive(password, salt, ITERATIONS))}`;
}

export async function checkPassword(password: string, encoded: string | undefined): Promise<boolean> {
  const [scheme, iterations, salt, key] = (encoded ?? "").split("$");
  if (scheme !== SCHEME || !iterations || !salt || !key) return false;
  const want = unb64(key);
  const got = await derive(password, unb64(salt), Number(iterations), want.length);
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want[i] ^ got[i];
  return diff === 0;
}
