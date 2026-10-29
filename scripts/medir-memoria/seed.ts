// Siembra usuarios ficticios, credenciales en modo sandbox y firma los tokens de sesión que usa load.cjs (solo Postgres local).
import { Pool } from "pg";
import { hashPassword } from "../../src/services/passwordHash";
import { signStaffSessionToken } from "../../src/services/sessionToken";
(async () => {
  const pool = new Pool({ connectionString: process.env.U });
  const h = await hashPassword("Prueba-Mem-2026!");
  const users = [["11111111-1111-4111-8111-111111111111", "admin.prueba@ejemplo.co", "admin"], ["22222222-2222-4222-8222-222222222222", "recepcion.prueba@ejemplo.co", "employee"]];
  for (const [id, email, role] of users)
    await pool.query("INSERT INTO staff_users (id,email,display_name,role,password_hash,must_change_password) VALUES ($1,$2,'Prueba',$3,$4,false) ON CONFLICT DO NOTHING", [id, email, role, h]);
  await pool.query(`INSERT INTO credentials_config (id,mode,configured,updated_at) VALUES (1,'sandbox','{"siigo":true,"provet":true}',now()) ON CONFLICT DO NOTHING`);
  await pool.query(`INSERT INTO catalog_mapping (id,payments,items) VALUES (1,'{}','[]') ON CONFLICT DO NOTHING`);
  const tokens: string[] = [];
  for (const [id, email, role] of users) {
    const r = await pool.query("SELECT password_hash, session_epoch FROM staff_users WHERE id=$1", [id]);
    tokens.push(await signStaffSessionToken({ id, email, role: role as "admin" | "employee", passwordHash: r.rows[0].password_hash, sessionEpoch: r.rows[0].session_epoch, mustChangePassword: false }));
  }
  console.log(JSON.stringify(tokens));
  await pool.end();
})();
