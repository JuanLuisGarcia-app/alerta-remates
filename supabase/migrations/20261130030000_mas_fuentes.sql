insert into fuentes (id, nombre, nivel, url, activa, via) values
  ('estado_otros', 'Otras entidades del Estado (Emilima, Serpar, Provías…)', 'facil', 'https://www.gob.pe', true, 'worker'),
  ('bbva_adjudicados', 'BBVA – Inmuebles adjudicados (venta)', 'medio', 'https://propiedadesenremate.pe/propiedades/', true, 'robot_peru')
on conflict (id) do update set activa = true, via = excluded.via, nombre = excluded.nombre;
