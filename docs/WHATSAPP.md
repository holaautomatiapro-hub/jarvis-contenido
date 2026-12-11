# WhatsApp (Ajustes → WhatsApp)

JARVIS puede mandarte por WhatsApp las imágenes del Laboratorio (Frases: posts, chats y notas) sin copiar ni pegar.
Lo hace con **Evolution API**, un servidor que conecta tu WhatsApp como «dispositivo vinculado».

> Evolution API no es la API oficial de WhatsApp. Úsalo para mandarte cosas a ti, no para envíos masivos:
> WhatsApp puede limitar o bloquear números que se usan para mandar mensajes en masa.

## Ponerlo en marcha

1. Instala tu servidor de Evolution API (con Docker) siguiendo su guía: https://doc.evolution-api.com
   Apunta la `AUTHENTICATION_API_KEY` que le pongas.
2. En JARVIS → **Ajustes → WhatsApp** escribe:
   - la dirección del servidor (por ejemplo `http://localhost:8080`),
   - la API key,
   - el nombre de la instancia (por defecto `jarvis`),
   - tu número, con el prefijo del país (por ejemplo `34` y tu número).
3. **Guardar** y **Conectar con QR**. En el móvil: WhatsApp → Ajustes → Dispositivos vinculados → Vincular un dispositivo, y escanea el código.
4. Cuando ponga «Conectado», **Mandarme una prueba**.

Los ajustes (también la API key) se guardan en la base de datos local de JARVIS, no en el repositorio.

Con WhatsApp conectado, en Laboratorio → Frases el botón de WhatsApp de cada imagen te la manda directamente, y
**A mi WhatsApp (n)** manda las elegidas. Sin conectar, el botón sigue como antes: copia la imagen y abre WhatsApp Web.

# Captions de clientes (Ajustes → Captions de clientes)

Para cada cliente, su caption. Cuando el Loop Engine programa un testimonio de ese cliente, usa ese caption tal
cual (con tu cierre debajo si no lo lleva ya) y no se lo pide a JARVIS. El nombre se compara sin mayúsculas ni
tildes; si no es exactamente igual, vale el único cliente cuyo nombre va dentro del otro («Rober» ↔ «Rober García»).

Al guardar, puedes cambiar también lo ya programado de esos clientes que aún no ha salido.
