export type LayerId =
  'icmbio_ucs_federais' | 'icmbio_embargos' | 'inpe_deter_amz';

export type BBox = [number, number, number, number];

export interface LayerCatalogItem {
  id: LayerId;
  name: string;
  shortName: string;
  category: 'conservation_unit' | 'embargo' | 'deforestation_alert';
  agency: string;
  description: string;
  protocol: 'OGC WFS 2.0.0';
  serviceUrl: string;
  typeName: string;
  nativeCrs: 'EPSG:4674';
  coverageScope: 'national' | 'biome_legal_amazon';
  coverageLabel: string;
  coverageBbox: BBox;
  license: string;
  attribution: string;
  maxQuerySpanDeg: number;
  defaultLimit: number;
  maxLimit: number;
  style: {
    fillColor: string;
    fillOpacity: number;
    lineColor: string;
    lineWidth: number;
  };
}

export interface LayerCatalogDefinition extends LayerCatalogItem {
  timeoutMs: number;
}

export const layerCatalog: readonly LayerCatalogDefinition[] = [
  {
    id: 'icmbio_ucs_federais',
    name: 'Unidades de Conservação Federais',
    shortName: 'UCs Federais',
    category: 'conservation_unit',
    agency: 'ICMBio / INDE',
    description:
      'Limites oficiais das Unidades de Conservação Federais geridas pelo ICMBio.',
    protocol: 'OGC WFS 2.0.0',
    serviceUrl: 'https://geoservicos.inde.gov.br/geoserver/ICMBio/ows',
    typeName: 'ICMBio:limiteucsfederais_a',
    nativeCrs: 'EPSG:4674',
    coverageScope: 'national',
    coverageLabel: 'Brasil (UCs Federais)',
    coverageBbox: [-73.991211, -34.011604, -25.290947, 5.271911],
    license: 'Dados Abertos Federais (ICMBio / INDE)',
    attribution: 'ICMBio / INDE — Limites das Unidades de Conservação Federais',
    maxQuerySpanDeg: 8,
    defaultLimit: 100,
    maxLimit: 250,
    timeoutMs: 12_000,
    style: {
      fillColor: '#15803d',
      fillOpacity: 0.22,
      lineColor: '#166534',
      lineWidth: 1.6,
    },
  },
  {
    id: 'icmbio_embargos',
    name: 'Áreas Embargadas (ICMBio)',
    shortName: 'Embargos ICMBio',
    category: 'embargo',
    agency: 'ICMBio / INDE',
    description:
      'Áreas embargadas pelo ICMBio. Não substitui bases de embargos de outros órgãos (ex.: IBAMA).',
    protocol: 'OGC WFS 2.0.0',
    serviceUrl: 'https://geoservicos.inde.gov.br/geoserver/ICMBio/ows',
    typeName: 'ICMBio:embargos_icmbio',
    nativeCrs: 'EPSG:4674',
    coverageScope: 'national',
    coverageLabel: 'Brasil (escopo ICMBio)',
    coverageBbox: [-73.592972, -32.691593, -32.399632, 4.027117],
    license: 'Dados Abertos Federais (ICMBio / INDE)',
    attribution: 'ICMBio / INDE — Áreas Embargadas',
    maxQuerySpanDeg: 6,
    defaultLimit: 150,
    maxLimit: 300,
    timeoutMs: 12_000,
    style: {
      fillColor: '#dc2626',
      fillOpacity: 0.28,
      lineColor: '#991b1b',
      lineWidth: 1.6,
    },
  },
  {
    id: 'inpe_deter_amz',
    name: 'Alertas de Desmatamento DETER (Amazônia Legal)',
    shortName: 'DETER Amazônia',
    category: 'deforestation_alert',
    agency: 'INPE / TerraBrasilis',
    description:
      'Alertas diários públicos anônimos (área ≥ 6,25 ha) para a Amazônia Legal.',
    protocol: 'OGC WFS 2.0.0',
    serviceUrl: 'https://terrabrasilis.dpi.inpe.br/geoserver/ows',
    typeName: 'deter-amz:deter_amz',
    nativeCrs: 'EPSG:4674',
    coverageScope: 'biome_legal_amazon',
    coverageLabel: 'Amazônia Legal',
    coverageBbox: [-73.666239, -18.036441, -44.000391, 5.011899],
    license: 'CC BY-SA 4.0 (INPE / TerraBrasilis)',
    attribution: 'INPE / TerraBrasilis — DETER Daily (Amazônia Legal)',
    maxQuerySpanDeg: 3,
    defaultLimit: 100,
    maxLimit: 200,
    timeoutMs: 18_000,
    style: {
      fillColor: '#ea580c',
      fillOpacity: 0.3,
      lineColor: '#9a3412',
      lineWidth: 1.5,
    },
  },
];
