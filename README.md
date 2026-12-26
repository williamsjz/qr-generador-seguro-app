# QR Seguro Local
Generador de códigos QR que funciona en el navegador. El historial se guarda en IndexedDB, en tu dispositivo.

## Publicar en GitHub Pages
1. En GitHub crea un repositorio nuevo, por ejemplo `qr-seguro-local` (público si usas el plan gratuito).
2. **Add file → Upload files** y arrastra el **contenido** de esta carpeta (no la carpeta ni el ZIP). `index.html` debe quedar en la raíz. Pulsa **Commit changes**.
3. **Settings → Pages → Build and deployment**: Source = *Deploy from a branch*, Branch = `main`, carpeta `/ (root)`, **Save**.
4. En unos minutos estará en `https://TU-USUARIO.github.io/qr-seguro-local/`

`.nojekyll` es un archivo oculto y opcional: si no se sube, la app funciona igual.

## Notas
- `css/styles.css` es Tailwind ya compilado: si agregas clases nuevas en `index.html`, hay que recompilarlo.
- El historial es propio de cada navegador. Usa "Exportar Respaldo JSON" para conservarlo.
- El título solo aparece en el PNG y en la imagen copiada, no en el SVG.
- El tema (claro, oscuro o automático) se guarda en `localStorage`.
- `vendor/lucide-subset.js` contiene solo los iconos usados. Para añadir otro, copia su contenido SVG desde https://lucide.dev en ese archivo.

## Cuenta y sincronización (opcional)
- Sin sesión, el historial se guarda solo en el navegador. Con sesión, se guarda en Firestore en `users/{uid}/qrRecords`.
- En Firebase: activar Correo/contraseña y Google, autorizar el dominio de GitHub Pages y publicar `firestore.rules`.
- `vendor/firebase.bundle.js` es el SDK de Firebase 12.19.0 empaquetado con esbuild (solo Auth y Firestore).
