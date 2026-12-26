import bcrypt from 'bcrypt';
import pg from 'pg';
process.env.JWT_SECRET ||= 'unused-by-this-script-0123456789abcdef';
const { schema, credentials } = await import('./auth.ts');
const { email, password } = credentials({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD });
const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
await db.query(schema);
// Never takes over an existing account.
const r = await db.query(`INSERT INTO users(name,email,password_hash,role) VALUES('Admin',$1,$2,'ADMIN') ON CONFLICT (email) DO NOTHING`,
  [email, await bcrypt.hash(password, 12)]);
await db.end();
console.log(r.rowCount ? 'Admin created' : 'Email already exists; nothing changed');
process.exitCode = r.rowCount ? 0 : 1;
