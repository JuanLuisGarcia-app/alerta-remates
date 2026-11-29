/**
 * Cálculos para el postor. Son referenciales: las condiciones exactas
 * están en las bases de cada remate.
 */

export interface CostoParticipacion {
  deposito_previo: number;        // oblaje (judicial) o arras/garantía según la fuente
  concepto_deposito: string;
  comision_martillero: number;
  igv_comision: number;
  total_estimado_al_ganar: number;
  notas: string[];
}

/** Precio base según la convocatoria en remates judiciales (CPC arts. 731 y 742: 2/3 de la tasación; -15 % en 2ª y otro -15 % en 3ª). Referencial. */
export function precioBaseJudicial(tasacion: number, convocatoria: 1 | 2 | 3): number {
  const factor = convocatoria === 1 ? 2 / 3 : convocatoria === 2 ? (2 / 3) * 0.85 : (2 / 3) * 0.85 * 0.85;
  return Math.round(tasacion * factor * 100) / 100;
}

/** Precio base de la SBN: baja 5 % en segunda y tercera convocatoria. */
export function precioBaseSbn(precioPrimera: number, convocatoria: 1 | 2 | 3): number {
  return Math.round(precioPrimera * Math.pow(0.95, convocatoria - 1) * 100) / 100;
}

export function costoParticipacion(opts: {
  fuente: string;
  precio_base: number;
  precio_tasacion?: number | null;
  oferta?: number;
  categoria: 'inmueble' | 'mueble';
}): CostoParticipacion {
  const oferta = opts.oferta ?? opts.precio_base;
  const notas: string[] = [];
  let deposito = 0, concepto = '', comision = 0;

  if (opts.fuente === 'remaju' || opts.fuente === 'el_peruano') {
    const tas = opts.precio_tasacion ?? opts.precio_base * 1.5;
    deposito = tas * 0.10;
    concepto = 'Oblaje: 10 % del valor de tasación (se devuelve si no ganas)';
    comision = 0; // en REMAJU el arancel judicial reemplaza a la comisión; se calcula aparte
    notas.push('Además se paga el arancel judicial por derecho de participación.');
    notas.push('El saldo se paga dentro del plazo que fija el juzgado.');
  } else if (opts.fuente === 'sunat_tributos' || opts.fuente === 'sat_lima' || opts.fuente === 'indecopi') {
    deposito = oferta * 0.30;
    concepto = 'Arras: 30 % de lo ofertado, en efectivo o cheque de gerencia';
    comision = oferta * (opts.categoria === 'inmueble' ? 0.015 : 0.03);
    notas.push('SUNAT cobra comisión del martillero de 1.5 % (inmuebles) o 3 % (muebles) más IGV.');
  } else if (opts.fuente === 'sbn' || opts.fuente === 'pronabi') {
    deposito = opts.precio_base * 0.10;
    concepto = 'Garantía de seriedad de oferta (revisa el % exacto en las bases)';
    notas.push('Las bases se compran o descargan antes de inscribirse.');
  } else {
    deposito = 0;
    concepto = 'Venta directa: separación según el banco o la entidad';
    notas.push('Los bancos suelen pedir una separación y luego firma de minuta.');
  }

  const igv = comision * 0.18;
  return {
    deposito_previo: redondear(deposito),
    concepto_deposito: concepto,
    comision_martillero: redondear(comision),
    igv_comision: redondear(igv),
    total_estimado_al_ganar: redondear(oferta + comision + igv),
    notas,
  };
}

const redondear = (n: number) => Math.round(n * 100) / 100;
