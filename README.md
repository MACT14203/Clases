# Musaico · Gestión de Clases (PWA)

App web instalable para llevar el registro completo de clases de música:
estudiantes, maestros, clases por mes, pagos, reposiciones, reportes PDF/CSV
y resumen contributivo. Sin servidores — todo se guarda local en tu teléfono.

## Cómo subirla a GitHub Pages

1. Entra a tu repo **Musaico-Clases-12026** en GitHub.
2. Borra (o respalda) los archivos viejos del repo.
3. Sube **todos** los archivos de esta carpeta manteniendo la estructura:
   ```
   index.html
   styles.css
   app.js
   manifest.json
   sw.js
   icons/
     icon-192.svg
     icon-512.svg
     README.md
   ```
4. En **Settings → Pages**, verifica que la rama publicada sea `main` (raíz `/`).
5. En 1–2 minutos tu app está en `https://mact14203.github.io/Musaico-Clases-12026/`.
6. **Importante:** abre la URL en tu teléfono, espera a que cargue completa, y luego
   "Añadir a pantalla de inicio". El service worker (`sw.js`) cachea todo para que
   funcione sin internet después de la primera carga.

## Primera vez que la usas

1. Abre la app → toca ⚙ arriba a la derecha.
2. Llena los **Ajustes** (email administrador, % aporte local, etc.).
3. Ve a **Maestros** → añade al menos un maestro (con su % de aporte al local).
4. Ve a **Estudiantes** → añade tus estudiantes. Las clases del mes se generan
   automáticamente según el día acordado.
5. Toca cualquier clase para cambiar su estado (verde, rojo, naranja, etc.).
6. Toca el botón de pago en cada estudiante para registrar cobros.

## Backups (recomendado mensual)

En **Ajustes → Exportar backup** se descarga un archivo JSON con todos tus datos.
Guárdalo en Google Drive o iCloud por si cambias de teléfono.

Para restaurar: **Ajustes → Importar backup**.

## Notas técnicas

- **Datos:** todo se guarda en `localStorage` del navegador (privado, en tu dispositivo).
- **PDF/CSV:** se generan localmente con jsPDF + autotable (cargados por CDN).
- **Email:** se abre tu app de correo predeterminada con el resumen como cuerpo —
  el PDF descargado se adjunta a mano.
- **WhatsApp:** los recordatorios abren `wa.me` con el mensaje pre-cargado.
- **Service worker:** versión `musaico-v2-2026-05`. Si haces cambios al código,
  incrementa el número en `sw.js` para que los usuarios reciban la actualización.

## Estados de clase y su impacto en el cobro

| Estado | Color | ¿Descuenta del pago? |
|---|---|---|
| Por ofrecer | amarillo | — (aún no ha pasado) |
| Completada | verde | No |
| Cancelada por maestro | rojo | Sí, hasta que se reponga |
| Cancelada estudiante (con aviso ≥24h) | naranja | Sí, hasta que se reponga |
| Cancelada estudiante (sin aviso) | rojo oscuro | **No** (cuenta como tomada) |
| Cancelada por acuerdo | gris | Sí |
| Reposición pendiente | violeta | Sí (mismo descuento) |
| Reposición completada | azul | No (ya se hizo) |
| Feriado | gris oscuro | No cuenta como clase |

El valor por clase se calcula dinámicamente: **$150 ÷ número de clases del mes**
(excluyendo feriados). Por ejemplo, mes con 4 lunes → $37.50/clase. Mes con 5 → $30.

---

Hecho con cariño para Musaico 🎵
