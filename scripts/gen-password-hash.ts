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
 * Sin alias `@/`: importa `hashPassword` por ruta relativa. `passwordHash.ts`
 * solo depende de `node:crypto`, así que `tsx` lo resuelve sin el grafo de Next.
 * Hasta 8.2 este script llevaba su propia copia de los parámetros (N=2^14);
 * subir `SCRYPT_PARAMS` la habría dejado generando hashes débiles en silencio.
 */
import { hashPassword } from "../src/services/passwordHash";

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

  const stored = await hashPassword(password);
  console.log(stored);
  console.error(
    "\nPéguelo tal cual en la variable de entorno en Vercel.\n\n" +
      "Regenere ADMIN_PASSWORD_HASH y EMPLOYEE_PASSWORD_HASH en el MISMO\n" +
      "despliegue: si una queda con el coste anterior, el tiempo de respuesta\n" +
      "del login revela qué correo existe.\n\n" +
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
