# CECyTO Vial
Educación vial para Villa Victoria. HTML5, CSS3, JavaScript, Bootstrap 5, Chart.js y Supabase.

## Configuración
1. Crea un proyecto en supabase.com.
2. En SQL Editor ejecuta `sql/esquema.sql`.
3. Copia la URL y la clave anon/publishable en `js/config.js`. Nunca uses la clave service_role.
4. Para la demostración escolar puedes desactivar "Confirm email" en Authentication.
5. Coloca los logos como `img/logo-cecyto.png` y `img/logo-cecytem.png`.
6. Abre el sitio con un servidor local (`python -m http.server`) y entra a http://localhost:8000.
7. Regístrate y ejecuta el UPDATE del final de `esquema.sql` para ser administrador.

## Uso
Visitantes: reglamento, infracciones, concientización y estadísticas.
Usuarios: cuestionario e historial. Administradores: gestión de contenido, estadísticas y roles.

## Publicación
Sube la carpeta a un repositorio de GitHub y activa Settings > Pages > rama main.

## Estructura
index.html, css/, js/, sql/, img/
