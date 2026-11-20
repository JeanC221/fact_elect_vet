# Opciones de hosting — datos recogidos el 2026-11-20

**Qué es esto.** Un registro de datos para que Jean decida; **no cambia ninguna decisión tomada**. Las decisiones vigentes
están en `docs/PROJECT_STATE.md` («Decisiones de plataforma», 2026-09-10) y `docs/AUDIT_REPORT.md` (decisión del
2026-10-14: **Vercel Pro**; §21: comparación y memoria medida). Este archivo las **actualiza con precios de hoy** y suma
las opciones que §21 no cubría.

**Clase de evidencia B** (límites y precios de plataforma, `.claude/CLAUDE.md`): valen solo dentro de su ventana.
**Vigencia: hasta el 2026-12-20.** Después, reconfirmar en cada página oficial antes de decidir.

Etiquetas de confianza: **[OFICIAL]** página o docs del proveedor leídas por búsqueda hoy · **[TERCERO]** blog o foro
(orientativo) · **[NO CONFIRMADO]** no apareció o las fuentes se contradicen.
Las cifras salen de resúmenes de búsqueda, no de abrir cada página de precios: **confirmar la cifra exacta en la página
oficial antes de pagar.**

---

## 1. Situación de partida

| Dato | Valor | Fuente |
|---|---|---|
| Hosting hoy | **Vercel Hobby**, región `cle1` (confirmado por Jean el 2026-10-14; hoy no se reconfirmó) | `AUDIT_REPORT.md` §«Decisión de hosting tomada» |
| Uso | Producción real; prueba en vivo con la primera factura real, sin fecha fija registrada | conversación |
| Hobby y uso comercial | Hobby es para uso **personal / no comercial**; «comercial» = cualquier despliegue que dé beneficio económico a alguien involucrado. **Que sea interno no exime.** Vercel puede cerrar proyectos Hobby sin aviso | [OFICIAL] [ToS](https://vercel.com/legal/terms), [Fair Use](https://vercel.com/docs/limits/fair-use-guidelines); foros: [TERCERO] |
| Registro previo | T-3 «Plan Vercel Pro: el ToS se incumple hoy por dos vías» (dueña) | `PROJECT_STATE.md` |
| Vercel no ha escrito | Jean confirma que **no han recibido aviso** | conversación |
| Cómo detecta Vercel el uso comercial | **No lo sé.** No encontré fuente que lo explique | — |
| Base de datos | Supabase `us-east-2` (Ohio) por `pg` directo, pooler `:6543`, `max: 5`. El respaldo nocturno trae un *keep-alive*: indica plan **Free** (**inferido, no confirmado**) | `src/services/db.ts`, `.github/workflows/backup.yml` |

## 2. Qué necesita la app del hosting [CÓDIGO, leído hoy]

| Requisito | Detalle | Consecuencia |
|---|---|---|
| Next.js **16.4.5**, Node **24.x** | `package.json` | El proveedor debe soportar Node 24 y Next 16 |
| Autorización en **`src/proxy.ts`** (antes middleware) | Toda la frontera de acceso es proxy + `requireAdmin` | Vercel es la implementación de referencia; otros pueden fallar aquí (ver Cloudflare) |
| Rutas largas | `maxDuration` **300 s** (`invoices`, `credit-notes`, `catalogs/sync`), 80 s, 60 s, 15 s | El límite por petición del proveedor debe cubrir 300 s |
| Login con **scrypt 2^17** | ≈ **128 MiB** por derivación | Bloquea Workers (128 MB por isolate) |
| Pool `pg` con CA propia | `@vercel/functions` → `attachDatabasePool` en `db.ts:2` | Quitarlo o hacerlo condicional fuera de Vercel |
| `after()` de Next.js | Auditoría tras responder (`withAudit.ts`) | Funciona con `next start` (medido en §21) |
| IP del cliente | `x-real-ip` (`clientIp.ts:18`) | Verificar cabecera en cada proveedor |
| Cabeceras de seguridad | `vercel.json` (HSTS, CSP, …); test `vercelSecurityHeaders.test.ts` | Pasarlas a `next.config.js` si se sale |
| Tareas programadas | **GitHub Actions** (`reconcile-claims.yml` cada hora, `backup.yml`), no Vercel Cron | No atan a ningún proveedor |
| Memoria | ≈ **290 MB** con 3–5 PCs (medido local, §21.3); sin límite de heap crece a GB | Starter de 512 MB solo con `--max-old-space-size=320` |
| Carga | 3–5 PCs, sondeo de la cola cada 20 s, ≈ 33–40 FV/día | Poca carga: el costo es el precio fijo, no el cómputo |

Salir de Vercel = **2–4 microtareas + repetir emisión, NC y concurrencia en Pruebas** (`AUDIT_REPORT.md` §21.1).
`@vercel/blob` solo se usa en un script de migración.

## 3. Comparación (USD/mes, sin impuestos, 2026-11-20)

| Opción | Precio fijo | Cabe la app | Uso comercial | Notas clave | Confianza |
|---|---|---|---|---|---|
| **Vercel Pro** | **$20** + $20 de consumo incluido; puesto extra $20; lectores gratis | Sí (cero migración) | Sí | 300 s por defecto, **800 s máx.** (1800 s en beta). CPU activa desde $0,128/h, memoria $0,0106/GB-h (iad1) | [OFICIAL] |
| **Vercel Hobby** (hoy) | $0 | Sí | **No** | Máx. 300 s, 2 GB / 1 vCPU. Cron diario | [OFICIAL] |
| **Render** | Compute: **Starter $7** (0,5 CPU, 512 MB), **Standard $25** (1 CPU, 2 GB). Cuota por *workspace*: Hobby $0, **Pro $25**, Scale $499 | Starter solo con límite de heap; Standard holgado | Hobby: **[NO CONFIRMADO]** | Timeout de petición **hasta 100 min**. Regiones: Oregon, **Ohio**, Virginia, Frankfurt, Singapore. Hobby: 5 GB de salida, PITR de BD 3 días | [OFICIAL]/[TERCERO] |
| **Railway** | Hobby **$5**, Pro **$20** por *workspace* (incluyen igual consumo). RAM $10/GB-mes, CPU $20/vCPU-mes, salida $0,05/GB | Sí | Hobby: «proyectos personales», ToS **contradictorio**; Pro: sí | Se cierra a los 5 min sin datos (§21.2). Regiones: **[NO CONFIRMADO]** | [OFICIAL]/[TERCERO] |
| **Fly.io** | shared-cpu-1x 512 MB ≈ **$3,69** siempre encendida (iad); 1 GB $6,70 | Sí (1 GB) | No leído | Sin plan gratis permanente. Ashburn barata. Requiere Dockerfile | [OFICIAL] |
| **DigitalOcean App Platform** | **$5** (1 vCPU compartido, 512 MiB, 50 GiB), **$12** (1 GiB, 150 GiB), $25 (2 GiB) | $12 cómodo | No leído | Droplet «desde $4» (cifra vieja, **[NO CONFIRMADO]**) | [OFICIAL] |
| **Heroku** | **Basic $7**, Standard-1X **$25**. Eco $5 es solo cuentas personales | Basic 512 MB | Eco: solo cuentas personales. Basic/Standard: sin restricción hallada | Región: no investigada | [OFICIAL] |
| **Koyeb** | Eco: nano $1,61 · micro $2,68 · **small $5,36 (1 GB)** · medium $10,71 (2 GB). Gratis: 1 servicio | Small | No leído | Eco en Washington, Frankfurt, Singapore | [OFICIAL]/[TERCERO] |
| **Northflank** | Pago por uso: CPU $0,01667/vCPU-h, memoria $0,00833/GB-h. Plan «Sandbox» gratis con tope de $20 | Sí | **[NO CONFIRMADO]** | Cifras de terceros | [TERCERO] |
| **Google Cloud Run** | Pago por uso; gratis 180 000 vCPU-s y 360 000 GiB-s/mes + 2 M peticiones (tarifas de us-central1) | Sí | No leído | Precios de us-east4/east5: **[NO CONFIRMADO]**. Atención: facturación por petición vs instancia | [OFICIAL] |
| **AWS Lightsail (contenedores)** | **Nano $7** (0,25 vCPU, 512 MB), Micro $10 (1 GB), Small $15 (0,5 vCPU, 1 GB). 500 GB de transferencia | Micro | No leído | Precio fijo, cobra aun apagado | [OFICIAL] |
| **AWS Amplify Hosting** | SSR: $0,30/M peticiones + $0,20/GB-h de cómputo; salida gratis 15 GB, luego $0,15/GB | Por probar | No leído | El plan gratuito dura 12 meses. Soporte de Next 16: **[NO CONFIRMADO]** | [OFICIAL] |
| **AWS App Runner** | $0,064/vCPU-h + $0,007/GB-h | — | — | **Cerrado a clientes nuevos desde el 2026-04-30** | [OFICIAL] |
| **Hetzner (VPS propio)** | **EE. UU. (Ashburn/Hillsboro): CPX11 ≈ $20,49 + IPv4 ≈ $0,60**, 1 TB. UE: CX23 ≈ €5,5–6 (lejos de Supabase Ohio) | Sí | No leído | Hubo alzas en abril y junio de 2026; cifras entre fuentes no coinciden | [TERCERO] |
| **Coolify / Dokploy** (sobre un VPS) | Gratis + el VPS | Sí | No aplica (servidor tuyo) | Ver §5: tú mantienes servidor, parches, respaldos | [TERCERO] |
| **Cloudflare Workers** (pago) | **mínimo $5**/cuenta, sin cobro de salida | **No, tal cual** | Sí | Memoria **128 MB por isolate** (bloqueo duro por scrypt); CPU hasta 5 min; OpenNext soporta Next 16 pero «Node Middleware» sin soporte | [OFICIAL]/[TERCERO] |
| **Netlify** | Free (300 créditos, pausa al agotarse), Personal **$9**, **Pro $20** (otro tercero dice $50, **sin confirmar**) | Por probar | **[NO CONFIRMADO]** | Límites de función en Pro: sin confirmar | [OFICIAL] parcial |
| **Firebase App Hosting** | — | — | — | **Descartado** el 2026-09-10 (middleware y sondeo de 20 s) | `PROJECT_STATE.md` |

## 4. Lectura (sin cambiar lo decidido)

1. **Opciones con precio fijo menor que Vercel Pro ($20)**, con cifras oficiales (términos de uso comercial casi todos sin leer, §6): **Render Starter $7**, Fly.io (~$3,69–6,70), Koyeb Eco small ($5,36), DigitalOcean $5–12, Heroku Basic $7, Lightsail $7–10. El ahorro es de **$10–16/mes**. Todos exigen salir de Vercel (§2).
2. **Render**: ojo, ahora hay **dos cobros**: el compute ($7) y la cuota del *workspace* (Hobby $0, Pro $25). §21.2 contaba «Hobby + Starter = $7». Si Render exigiera el workspace Pro para uso comercial, el total sería **$32**. Los términos del Hobby **no se confirmaron**. Dato nuevo: PITR de BD y retención de logs dependen del workspace.
3. **Hetzner**: el precio «de $5» **solo vale en Europa**. En EE. UU. ronda **$20,49**, igual que Vercel Pro, y exige operar el servidor. No es una opción barata para esta app.
4. **Cloudflare Workers** sigue bloqueado por la memoria de 128 MB por isolate (scrypt 2^17), además de `pg` con CA propia (Hyperdrive) y `proxy.ts`. Corrección a lo que dije en la conversación: «mínimo $5» es cierto, pero **no sirve para migrar sin reauditar auth**.
5. **Salir de Hobby es el punto crítico, no el precio.** Hobby no permite uso comercial y puede cerrarse sin aviso: es un riesgo de **continuidad** de facturación, no solo de costo.
6. **Costo total de la pila**: el hosting no es lo único. Supabase **Free** pausa la base tras **1 semana** de baja actividad (el *keep-alive* lo evita), **no trae respaldos**, y PITR es un complemento de **$100/mes**. Supabase **Pro** cuesta **$25/mes** (respaldo diario de 7 días, nunca se pausa). Los términos de uso comercial de Supabase **no se confirmaron**. El respaldo propio de la app (`backup.yml`) cubre el hueco de respaldos.

## 5. Costo operativo que los precios no muestran

- **Servidor propio (Hetzner + Coolify/Dokploy):** parches del sistema, actualizaciones de Coolify (hubo CVE en enero de 2026, corregidos en abril), monitoreo, respaldos y alguien de guardia. Una compilación de Next.js puede necesitar 1,5–3 GB de RAM. Para una clínica sin equipo de sistemas es el peor candidato.
- **PaaS con contenedor (Render, Fly, DO, Heroku, Koyeb, Lightsail):** menos operación, pero **sin Vercel** hay que migrar y volver a probar emisión, nota crédito y concurrencia. Vigilar la memoria la primera semana (§21.3).
- **Migrar justo antes de la primera factura real** suma dos riesgos a la vez; §21.4 ya lo advertía.

## 6. Qué no se pudo confirmar

- **Render Hobby y producción** (términos escritos); si Render Hobby permite uso comercial.
- **Railway**: términos vigentes (los de 2021 dicen «no comercial»; foros dicen que Hobby se tolera) y **regiones**.
- **Cloud Run**: tarifas en us-east4/us-east5; **Amplify**: soporte de Next 16; **Netlify**: precio de Pro, límites de función y términos comerciales.
- **Koyeb, Northflank, Fly, DigitalOcean, Heroku, Cloud Run, Lightsail, Amplify**: términos de uso comercial no leídos; **Heroku**: región no investigada.
- **Hetzner EE. UU.**: página oficial de precios no leída; las cifras salen de terceros que no coinciden.
- **Supabase**: términos de uso comercial y plan realmente contratado.
- **Plan real de Vercel de la clínica** (equipo `dev-12b1`): la sesión no tiene acceso al equipo (403).
- **Cómo detecta Vercel el uso comercial.**
- Todas las cifras: confirmar en la página oficial el día de pagar.

## 7. Fuentes consultadas (2026-11-20)

- Vercel: [Pro plan](https://vercel.com/docs/plans/pro-plan) · [Pricing](https://vercel.com/docs/pricing) · [Limits](https://vercel.com/docs/limits) · [Functions limits](https://vercel.com/docs/functions/limitations) · [Fair use](https://vercel.com/docs/limits/fair-use-guidelines) · [ToS](https://vercel.com/legal/terms)
- Render: [Pricing](https://render.com/pricing) · [Regions](https://render.com/docs/regions) · [Compute plans](https://render.com/docs/compute-plans) · [Updated plans](https://render.com/changelog/updated-plans-for-render-workspaces)
- Railway: [Plans](https://docs.railway.com/pricing/plans) · [Pricing](https://railway.com/pricing)
- Fly.io: [Resource pricing](https://docs.fly.io/about/pricing)
- DigitalOcean: [App Platform pricing](https://docs.digitalocean.com/products/app-platform/details/pricing/)
- Heroku: [Pricing](https://www.heroku.com/pricing/) · [Usage & billing](https://devcenter.heroku.com/articles/usage-and-billing)
- Koyeb: [Instances](https://koyeb.com/docs/reference/instances) · Northflank: [Pricing](https://www.northflank.com/pricing)
- Google Cloud: [Cloud Run pricing](https://cloud.google.com/run/pricing)
- AWS: [Lightsail pricing](https://aws.amazon.com/lightsail/pricing/) · [Amplify pricing](https://aws.amazon.com/amplify/pricing/) · [App Runner pricing](https://aws.amazon.com/apprunner/pricing/)
- Cloudflare: [Workers limits](https://developers.cloudflare.com/workers/platform/limits/) · [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) · [OpenNext](https://opennext.js.org/cloudflare)
- Netlify: [Pricing](https://www.netlify.com/pricing/) · [Credit-based plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/)
- Supabase: [Pricing](https://supabase.com/pricing) · [Free project pausing](https://supabase.com/kb/faqs/platform/free-project-pausing) · [Billing FAQ](https://supabase.com/docs/guides/platform/billing-faq)
- Hetzner (terceros): [bitdoze](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/) · [devshot](https://devshot.co/blog/hetzner-cloud-pricing) · Coolify/Dokploy: [LogRocket](https://blog.logrocket.com/dokploy-vs-coolify-production/)
