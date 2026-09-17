/**
 * gen-password-hash.ts — genera el hash scrypt de una contraseña de personal
 * para pegarlo en `ADMIN_PASSWORD_HASH` / `EMPLOYEE_PASSWORD_HASH` en Vercel.
 *
 * D1 (2026-09-17): sustituye al one-liner de `crypto.subtle.digest('SHA-256')`
 * que documentaba `.env.example` hasta esta sesión. Aquel formato —SHA-256 sin
 * sal ni coste— ya NO se acepta: `authenticate` lo rechaza como fallo de
 * configuración (`missing_credentials`), no como contraseña incorrecta.
 *
 * ## Uso (en la máquina de quien administra las credenciales, nunca aquí)
 *
 *     read -rs "?Contraseña: " PW && printf '%s' "$PW" | npx tsx scripts/gen-password-hash.ts; unset PW
 *
 * (Ese `read -rs` es de zsh. En bash: `read -rs -p "Contraseña: " PW`.)
 *
 * La contraseña entra por stdin y NO se imprime nunca.
 *
 * ## Por qué la contraseña no es un argumento
 *
 * `npx tsx script.ts 'miClave'` queda en `~/.zsh_history` en claro y es visible
 * en `ps` mientras corre. Por stdin no pasa ninguna de las dos cosas.
 *
 * ## Por qué el ocultamiento del eco lo hace el shell y no este script
 *
 * Suprimir el eco del terminal desde Node sin dependencias exige parchear
 * internals de `readline` (`_writeToOutput`), que se rompen de formas distintas
 * según haya TTY o tubería. `read -rs` lo hace correctamente y es parte del
 * shell que ya se está usando. Menos código propio en el camino de una
 * credencial es mejor código.
 *
 * El hash resultante no es secreto igual que la contraseña, pero tampoco es
 * público: va directo a la variable de entorno en Vercel. No lo pegue en un
 * chat, un issue ni un archivo del repositorio.
 *
 * Standalone, sin alias `@/` — misma convención que `medir-h1.ts` y
 * `smoke-h11.ts`, para que corra con `tsx` sin resolver paths de Next.
 */
import { randomBytes, scrypt } from "node:crypto";

/**
 * DUPLICACIÓN DELIBERADA de `src/services/passwordHash.ts`, y de las pocas que
 * el proyecto acepta a conciencia: este script tiene que correr con `tsx` sin
 * arrastrar el alias `@/` ni el grafo de módulos de Next, igual que
 * `medir-h1.ts`. A cambio, el test `verifies a pinned vector` de
 * `passwordHash.test.ts` congela el formato, así que una deriva entre los dos
 * lados produce un hash que la app rechaza y que ese test detecta.
 */
const PARAMS = { N: 16384, r: 8, p: 1, keylen: 32 };
const SALT_BYTES = 16;

/** Lee stdin completo. La contraseña nunca se escribe a disco ni se imprime. */
function readStdin(): Promise<string> {
  return new Promise((resolve, reject) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => resolve(data));
    process.stdin.on("error", reject);
  });
}

function hash(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, PARAMS.keylen, { ...PARAMS, maxmem: 256 * 1024 * 1024 }, (err, derived) => {
      if (err) reject(err);
      else resolve(derived);
    });
  });
}

async function main(): Promise<void> {
  if (process.argv.length > 2) {
    console.error(
      "No pase la contraseña como argumento: queda en el historial del shell y en `ps`.\n" +
        "Use:  read -rs \"?Contraseña: \" PW && printf '%s' \"$PW\" | npx tsx scripts/gen-password-hash.ts; unset PW",
    );
    process.exit(1);
  }

  if (process.stdin.isTTY) {
    console.error(
      "Esperando la contraseña por stdin y no hay tubería — se quedaría colgado.\n" +
        "Use:  read -rs \"?Contraseña: \" PW && printf '%s' \"$PW\" | npx tsx scripts/gen-password-hash.ts; unset PW",
    );
    process.exit(1);
  }

  // Solo se quita un salto final (el que añadiría un `echo` en vez de `printf`).
  // Ningún otro recorte: una contraseña puede llevar espacios internos y deben
  // contar.
  const password = (await readStdin()).replace(/\r?\n$/, "");

  if (password.length < 8) {
    // Mismo mínimo que `loginFormSchema` en `src/mappers/auth.ts`. Generar el
    // hash de una contraseña que el formulario de login va a rechazar deja una
    // credencial imposible de usar en Vercel.
    console.error("La contraseña debe tener al menos 8 caracteres (igual que el formulario de login).");
    process.exit(1);
  }
  if (password !== password.trim()) {
    // `loginFormSchema` hace `.trim()` sobre lo que se teclea, así que una
    // contraseña con espacios al borde nunca llegaría intacta a la verificación
    // y el login fallaría siempre.
    console.error("La contraseña no puede empezar ni terminar en espacios: el formulario de login los recorta.");
    process.exit(1);
  }

  const salt = randomBytes(SALT_BYTES);
  const derived = await hash(password, salt);
  const stored = [
    "scrypt",
    PARAMS.N,
    PARAMS.r,
    PARAMS.p,
    salt.toString("base64url"),
    derived.toString("base64url"),
  ].join("$");

  console.log(stored);
  console.error(
    "\nPéguelo tal cual en la variable de entorno en Vercel.\n\n" +
      "Un cambio de variable NO afecta a los despliegues ya existentes: hay que\n" +
      "REDESPLEGAR para que tome efecto. En ese redespliegue, todas las sesiones\n" +
      "vivas de ese rol quedan revocadas (A-3) y su personal tendrá que entrar de\n" +
      "nuevo. Verifique que puede iniciar sesión con la contraseña nueva ANTES de\n" +
      "cerrar la sesión que tenga abierta.",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
