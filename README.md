# Salas

Aplicación multiempresa para reservar salas de reunión. Cada colaborador gestiona sus reservas. Los administradores crean salas y colaboradores, consultan todas las reservas de su empresa y descargan el reporte mensual.

## Instalación local

1. Usa Node.js 22.18 o superior y ejecuta `npm ci`.
2. En un proyecto Supabase de pruebas, aplica en orden las migraciones pendientes de [supabase/migrations](supabase/migrations). La cuarta incorpora los datos opcionales de sala y los roles del formulario de administración.
3. Crea `.env.local` con la URL y las claves del proyecto. La clave secreta habilita el ingreso por código para los colaboradores nuevos. Guárdala solo en variables del servidor.

   ```dotenv
   NEXT_PUBLIC_SUPABASE_URL=https://tu-proyecto.supabase.co
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=tu_clave_publicable
   SUPABASE_SECRET_KEY=tu_clave_secreta
   ```

4. En Supabase Auth, habilita solo el proveedor de correo y desactiva el registro público. Configura el SMTP para el envío real y usa `{{ .Token }}` en la plantilla **Magic Link** para que el destinatario reciba el código. Usa un proyecto de pruebas controlado, con las cuentas previas revisadas antes de desactivar el registro público. [Plantillas de correo de Supabase](https://supabase.com/docs/guides/auth/auth-email-templates)
5. Crea dos empresas en `public.companies`. En **Authentication → Users**, crea un administrador y un colaborador con contraseña y correo confirmado para cada empresa. Crea cuatro filas en `public.profiles` con el UUID de Auth en `auth_user_id`, el UUID correspondiente en `company_id`, y los campos `name`, `email`, `area` y `role` (`admin` o `member`). Usa correos distintos y en minúsculas. Crea una sala por empresa desde la aplicación con ambas cuentas administradoras.
6. Ejecuta `npm run dev` y abre [Salas en localhost](http://localhost:3000).
7. La quinta migración aplica el vencimiento por inactividad y exige volver a iniciar sesión a quienes tenían una sesión abierta antes del cambio.
8. SUPABASE_SECRET_KEY se usa en el servidor para registrar sesiones de Salas y preparar el ingreso por código de los nuevos usuarios.

## Alta y reporte

El alta individual y la carga masiva crean perfiles de colaborador o administrador dentro de la empresa de la sesión. Quien recibe el alta puede solicitar un código desde **Recibir un código por correo**. La aplicación prepara su cuenta de Auth al solicitar el primer código y activa el perfil tras verificar el correo. Los cuatro usuarios habilitados en el paso 5 también pueden ingresar con contraseña.

El CSV debe tener las columnas `nombre,correo,área`, con un máximo de 500 usuarios y 256 KB. Admite una cuarta columna opcional `rol` con los valores `colaborador` o `administrador`. Si se omite, el rol es colaborador. Admite UTF-8, coma o punto y coma y campos entre comillas. Los errores de validación indican la fila del archivo. Si una fila falla, PostgreSQL conserva el padrón anterior.

```csv
nombre,correo,área
Ana Pérez,ana@example.test,Operaciones
Luis Díaz,luis@example.test,Operaciones
```

El reporte suma los minutos de reservas activas en el mes calendario de Colombia. Una reserva que cruza el límite del mes aporta únicamente la duración dentro del período. El umbral cuenta todos los perfiles de cada área en el padrón actual, incluidos los pendientes de activación. Las áreas con menos de cinco perfiles aparecen juntas bajo **Otras áreas**. La tabla y el CSV usan la misma función SQL.

## Modelo de datos

| Tabla | Datos principales |
| --- | --- |
| `companies` | Empresa y nombre. |
| `profiles` | Empresa, identidad de Supabase Auth, correo único, área y rol. El vínculo de Auth se completa tras la activación. |
| `rooms` | Sala y empresa propietaria, con capacidad, ubicación y equipamiento opcionales. |
| `reservations` | Empresa, sala, perfil, inicio, fin, estado y fecha de cancelación. |
| `private.salas_sessions` | Identificador de la sesión de Supabase Auth, usuario y fecha de la última actividad. |

## Seguridad y decisiones

- RLS limita las lecturas a la empresa de la sesión. El administrador puede leer sus perfiles y reservas. El colaborador puede leer su propio perfil y sus reservas. Ambos pueden consultar el catálogo de salas de su empresa.
- Los permisos de escritura permiten al administrador crear salas y a cada usuario crear, editar y cancelar sus propias reservas activas. Las claves foráneas compuestas mantienen sala y perfil dentro de la empresa. Un trigger conserva el horario y registra la fecha de cancelación.
- PostgreSQL aplica una restricción de exclusión GiST para impedir horarios superpuestos aun bajo concurrencia. El intervalo incluye el inicio y excluye el fin, de modo que dos reservas consecutivas pueden compartir el minuto de transición.
- La función de altas verifica el rol administrador, deduce su empresa y valida los roles del lote. Valida el lote completo dentro de una transacción y devuelve un mensaje genérico si un correo ya está asociado a un perfil. La unicidad global del correo refleja que cada cuenta pertenece a una sola empresa.
- El reporte usa RLS y comprueba el rol antes de agregar. La descarga exige sesión, comparte el cálculo de la tabla y desactiva el almacenamiento en caché. El CSV escapa los nombres de área y neutraliza valores que una hoja de cálculo podría interpretar como fórmulas.
- La clave pública y la sesión se usan para las consultas normales. La clave secreta se usa en el servidor para preparar cuentas de Auth sin contraseña y marcarlas con metadatos de administración. Auth exige una identidad confirmada para enviar el código con el registro público deshabilitado. El primer acceso requiere probar la posesión del correo mediante el código.
- Salas exige volver a iniciar sesión después de 30 minutos sin consultas ni acciones protegidas. PostgreSQL comprueba el vencimiento para impedir que una sesión inactiva siga consultando o modificando datos. La renovación automática del token no cuenta como actividad.

## Qué haría distinto con más tiempo

Automatizaría las pruebas en el navegador con cuentas de administrador y colaborador de dos empresas. Así podría verificar en cada cambio que los usuarios solo acceden a los datos de su empresa y que los flujos de reserva, carga CSV y descarga del reporte siguen funcionando.

También guardaría el área del usuario al momento de crear la reserva. Actualmente, el reporte mensual usa el área que figura en su perfil al consultarlo. Con ese cambio, una reasignación de área no modificaría los reportes de meses anteriores.

## Pruebas

```bash
# Validaciones locales
npm test
npm run lint
npm run build

# Integración con la sala de pruebas
npm run test:concurrency
```

Para concurrencia, agrega `SALAS_TEST_EMAIL`, `SALAS_TEST_PASSWORD` y `SALAS_TEST_ROOM_ID` a `.env.test.local` con una asignación `CLAVE=valor` por línea. Usa una cuenta administradora de prueba y el UUID de una sala de pruebas de su empresa. El script envía dos inserciones autenticadas para el mismo intervalo, comprueba una escritura exitosa y el error `23P01`, verifica una única reserva activa y cancela la reserva de prueba. La cancelación queda en el historial.

- [Aislamiento RLS](supabase/test/rls_isolation.sql) verifica las cuatro cuentas del conjunto de datos original. Ejecútalo con los correos, las empresas y los conteos esperados de ese conjunto.
- [Usuarios y reportes](supabase/test/users_and_reports.sql) usa datos propios y revierte la transacción. Verifica rechazo del lote inválido, alta válida, activación del perfil, acceso por rol, aislamiento entre empresas, umbral, cancelaciones y corte mensual.

La configuración del correo y la verificación del código de activación requieren un proyecto Supabase con la tercera migración y SMTP configurados. Los datos de acceso se entregan por separado.
