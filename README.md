# Pizarra Navidad 2026

Marcador del torneo. Quien entra ve la pizarra y el ranking. El calendario, pedir hora y los resultados solo los ve el administrador.

La base es un archivo, `data/pizarra.sqlite`. En esta máquina no hay Docker ni PostgreSQL, y para una sola mesa el archivo se copia y se respalda entero.

## Local

```bash
npm install
npm test
npm run dev
```

Abre http://127.0.0.1:5173 desde el celular en la misma red (Vite muestra la IP). La clave de admin, si no defines `ADMIN_PASSWORD`, es `navidad`. Cámbiala en `.env` antes de publicar.

El torneo de ejemplo es Navidad 2026, bola 10, carrera a 11, Motopsycho, del 4 al 20 de diciembre, con el rol de todos contra todos ya creado y sin horarios.

Cuando se abre una serie en la mesa, y otra vez cuando queda ganada, la pizarra avisa al grupo de WhatsApp *Torneo Navideño* con el WAHA de InterneX. Los dos mensajes llevan la URL de la aplicación para ver la pizarra en vivo y los resultados: `https://billarone.app`, o `PUBLIC_URL` si la defines. En la VM 102 ese servicio escucha en el puerto `3001`. Pon en el `.env` del servidor la misma `WAHA_API_KEY` del stack de monitoring; en producción, si no defines `WAHA_URL`, se usa `http://host.docker.internal:3001`. Si el número de InterneX está en el grupo, basta el nombre; `WA_TORNEO_GROUP_ID` fija el JID si hace falta. Sin la clave el marcador sigue igual y no se envía nada. El aviso de inicio sale una vez por apertura; si sacas la serie de la mesa y la vuelves a abrir, sale de nuevo. Un resultado corregido manda otro aviso; deshacer el rack final borra el aviso para que el próximo cierre vuelva a salir. Después de cambiar el `.env`, recrea el contenedor.

## Publicar

`npm run build` y `npm start` sirven la pizarra y `/api` en el puerto `8787`. El proxy del VPS (`billiards.magnetoxx24.io`) apunta a ese puerto. No publiques la carpeta `data`.
