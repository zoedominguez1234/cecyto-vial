-- CECyTO Vial: ejecutar completo en Supabase > SQL Editor (una sola vez)
create table roles (id smallint primary key, nombre text unique not null);
insert into roles values (1,'admin'),(2,'usuario');

create table perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null,
  rol_id smallint not null default 2 references roles(id),
  creado timestamptz not null default now()
);
create table categorias (id bigint generated always as identity primary key, nombre text unique not null);
create table articulos (
  id bigint generated always as identity primary key,
  categoria_id bigint not null references categorias(id),
  numero text not null, titulo text not null, resumen text not null
);
create table infracciones (
  id bigint generated always as identity primary key,
  articulo_id bigint not null references articulos(id) on delete cascade,
  nombre text not null, riesgo text not null, recomendacion text not null
);
create table preguntas (
  id bigint generated always as identity primary key,
  articulo_id bigint references articulos(id) on delete set null,
  enunciado text not null, opcion_a text not null, opcion_b text not null, opcion_c text not null,
  correcta char(1) not null check (correcta in ('a','b','c'))
);
create table evaluaciones (
  id bigint generated always as identity primary key,
  usuario_id uuid not null references perfiles(id) on delete cascade,
  aciertos int not null, total int not null check (total > 0),
  fecha timestamptz not null default now()
);
create table estadisticas (
  id bigint generated always as identity primary key,
  anio int not null check (anio between 1990 and 2100),
  tipo text not null check (tipo in ('infraccion','accidente')),
  cantidad int not null check (cantidad >= 0),
  fuente text not null,
  unique (anio, tipo)
);

-- Perfil automático al registrarse (siempre con rol usuario)
create function crear_perfil() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into perfiles (id, nombre) values (new.id, coalesce(nullif(new.raw_user_meta_data->>'nombre',''), 'Usuario'));
  return new;
end $$;
create trigger al_registrar after insert on auth.users for each row execute function crear_perfil();

create function es_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from perfiles where id = auth.uid() and rol_id = 1) $$;

-- Las preguntas se entregan sin la respuesta correcta
create function obtener_preguntas() returns table (id bigint, enunciado text, opcion_a text, opcion_b text, opcion_c text)
language sql security definer set search_path = public as
$$ select id, enunciado, opcion_a, opcion_b, opcion_c from preguntas order by random() limit 10 $$;

-- La calificación se calcula en el servidor. respuestas = {"id_pregunta":"a", ...}
create function calificar(respuestas jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare n int; ok int; detalle jsonb;
begin
  if auth.uid() is null then raise exception 'Inicia sesión'; end if;
  select count(*), count(*) filter (where p.correcta = r.value),
         jsonb_agg(jsonb_build_object('pregunta', p.enunciado, 'acierto', p.correcta = r.value,
           'correcta', case p.correcta when 'a' then p.opcion_a when 'b' then p.opcion_b else p.opcion_c end,
           'articulo', a.numero))
    into n, ok, detalle
    from jsonb_each_text(respuestas) r
    join preguntas p on p.id = r.key::bigint
    left join articulos a on a.id = p.articulo_id;
  if n <> least(10, (select count(*) from preguntas)) or n = 0 then raise exception 'Cuestionario incompleto'; end if;
  insert into evaluaciones (usuario_id, aciertos, total) values (auth.uid(), ok, n);
  return jsonb_build_object('aciertos', ok, 'total', n, 'detalle', detalle);
end $$;
revoke execute on function obtener_preguntas(), calificar(jsonb) from public, anon;
grant execute on function obtener_preguntas(), calificar(jsonb) to authenticated;

-- Seguridad a nivel de fila (RLS)
alter table roles enable row level security;
alter table perfiles enable row level security;
alter table categorias enable row level security;
alter table articulos enable row level security;
alter table infracciones enable row level security;
alter table preguntas enable row level security;
alter table evaluaciones enable row level security;
alter table estadisticas enable row level security;

create policy leer on roles for select using (true);
create policy leer on perfiles for select using (id = auth.uid() or es_admin());
create policy admin_edita on perfiles for update using (es_admin()) with check (es_admin());
create policy leer on categorias for select using (true);
create policy leer on articulos for select using (true);
create policy leer on infracciones for select using (true);
create policy leer on estadisticas for select using (true);
create policy admin_todo on categorias for all using (es_admin()) with check (es_admin());
create policy admin_todo on articulos for all using (es_admin()) with check (es_admin());
create policy admin_todo on infracciones for all using (es_admin()) with check (es_admin());
create policy admin_todo on preguntas for all using (es_admin()) with check (es_admin());
create policy admin_todo on estadisticas for all using (es_admin()) with check (es_admin());
create policy leer on evaluaciones for select using (usuario_id = auth.uid() or es_admin());

-- Contenido inicial: resumen del Reglamento de Tránsito del Estado de México
insert into categorias (nombre) values ('Conducción segura'),('Circulación'),('Motocicletas'),('Documentos y vehículo'),('Peatones'),('Señales');
insert into articulos (categoria_id, numero, titulo, resumen)
select c.id, v.numero, v.titulo, v.resumen from (values
 ('Conducción segura','90 fr. IV','Cinturón de seguridad','El conductor y todos los pasajeros deben usar correctamente el cinturón.'),
 ('Conducción segura','90 fr. XXVI','Teléfono celular','No usar el celular con el vehículo en movimiento.'),
 ('Conducción segura','90 fr. XVI y XVII','Alcohol y drogas','Está prohibido conducir en estado de ebriedad o bajo efecto de drogas.'),
 ('Conducción segura','90 fr. XXII','Arrancones','Se prohíben carreras y arrancones en la vía pública.'),
 ('Circulación','64','Límites de velocidad','En centros de población el máximo es 50 km/h y 20 km/h en zonas escolares, hospitales y lugares concurridos, salvo señalamiento distinto.'),
 ('Circulación','63','Sentido contrario','Se prohíbe circular en sentido contrario, salvo vehículos de emergencia autorizados.'),
 ('Circulación','59 fr. IV','Luz roja','Detenerse en la línea de alto.'),
 ('Motocicletas','89 fr. VII','Casco','Conductor y acompañante deben usar casco certificado, bien colocado y ajustado, y anteojos protectores.'),
 ('Documentos y vehículo','90 fr. III','Licencia y documentos','Portar licencia o permiso vigente y la documentación del vehículo.'),
 ('Documentos y vehículo','90 Bis','Seguro','Los vehículos particulares deben tener seguro de responsabilidad civil vigente.'),
 ('Peatones','93','Paso peatonal','En cruces sin semáforo ni agente, el conductor debe detenerse y ceder el paso.'),
 ('Señales','53','Tipos de señales','Las señales son preventivas, restrictivas e informativas.')
) v(cat,numero,titulo,resumen) join categorias c on c.nombre = v.cat;

insert into infracciones (articulo_id, nombre, riesgo, recomendacion)
select a.id, v.nombre, v.riesgo, v.rec from (values
 ('90 fr. IV','No usar cinturón','Lesiones graves o salir expulsado en un choque.','Abrocharlo antes de arrancar.'),
 ('90 fr. XXVI','Usar el celular al conducir','Distracción y menor tiempo de reacción.','Detenerse antes de usarlo.'),
 ('90 fr. XVI y XVII','Conducir ebrio o drogado','Choques graves y muertes.','Designar conductor.'),
 ('64','Exceso de velocidad','Mayor distancia de frenado.','Respetar límites y señales.'),
 ('59 fr. IV','Pasarse la luz roja','Choques laterales y atropellos.','Frenar con anticipación.'),
 ('89 fr. VII','Circular en moto sin casco','Lesiones en la cabeza.','Usar casco bien ajustado.')
) v(numero,nombre,riesgo,rec) join articulos a on a.numero = v.numero;

insert into preguntas (articulo_id, enunciado, opcion_a, opcion_b, opcion_c, correcta)
select a.id, v.q, v.a, v.b, v.c, v.k from (values
 ('90 fr. IV','¿Quién debe usar cinturón de seguridad?','Solo el conductor','Conductor y pasajeros','Solo en carretera','b'),
 ('90 fr. XXVI','¿Cuándo puedes manipular el celular?','Con el vehículo detenido','En calles tranquilas','A baja velocidad','a'),
 ('90 fr. XVI y XVII','Si estás en estado de ebriedad debes...','Manejar despacio','Tomar café y manejar','No conducir','c'),
 ('64','Velocidad máxima general en centros de población','80 km/h','50 km/h','70 km/h','b'),
 ('64','Velocidad máxima en zona escolar con concurrencia','20 km/h','40 km/h','50 km/h','a'),
 ('59 fr. IV','Ante la luz roja debes...','Avanzar con cuidado','Acelerar','Detenerte en la línea de alto','c'),
 ('89 fr. VII','¿Quién usa casco en una motocicleta?','Solo quien conduce','Conductor y acompañante','Nadie en trayectos cortos','b'),
 ('63','Circular en sentido contrario está...','Prohibido, salvo emergencias autorizadas','Permitido de noche','Permitido en tramos cortos','a'),
 ('93','En un cruce peatonal sin semáforo, con peatones cruzando, debes...','Tocar el claxon','Rodearlos','Detenerte y ceder el paso','c'),
 ('53','Una señal que advierte un peligro es...','Informativa','Preventiva','Restrictiva','b')
) v(numero,q,a,b,c,k) join articulos a on a.numero = v.numero;

-- Después de registrarte en el sitio, conviértete en administrador:
-- update perfiles set rol_id = 1 where id = (select id from auth.users where email = 'TU_CORREO');
