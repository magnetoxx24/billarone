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

## Publicar

`npm run build` y `npm start` sirven la pizarra y `/api` en el puerto `8787`. El proxy del VPS (`billiards.magnetoxx24.io`) apunta a ese puerto. No publiques la carpeta `data`.
