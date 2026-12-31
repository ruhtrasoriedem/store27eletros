import type { Product } from "@/types/store";

export const FREE_SHIPPING_THRESHOLD_CENTS = 49900; // R$ 499,00
export const STANDARD_SHIPPING_CENTS = 2990; // R$ 29,90

export const BRAZIL_STATES = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO",
  "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI",
  "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
] as const;

export type BrazilState = (typeof BRAZIL_STATES)[number];

/**
 * Fallback catalog used strictly for storefront UI rendering before Supabase
 * credentials are configured. Checkout NEVER trusts fallback data and ALWAYS
 * resolves prices directly from Supabase on the backend.
 */
export const FALLBACK_CATALOG_PRODUCTS: Product[] = [
  {
    id: "27000000-0000-4000-8000-000000000001",
    slug: "fone-anc-studio-s27-pro",
    sku: "S27-AUD-001",
    name: "Fone ANC Studio S27 Pro",
    short_description:
      "Cancelamento ativo de ruído híbrido de 48dB, drivers de titânio 40mm e 50h de bateria.",
    description:
      "Projetado para foco absoluto e fidelidade de estúdio. O Fone ANC Studio S27 Pro combina estrutura em alumínio escovado, almofadas em espuma viscoelástica acústica, Bluetooth 5.4 multiponto com suporte a LDAC e carregamento rápido USB-C.",
    category: "Áudio",
    price_cents: 129900,
    compare_at_price_cents: 149900,
    currency: "BRL",
    stock_quantity: 24,
    image_url: "/products/fone-anc-s27.jpg",
    specs: {
      Autonomia: "50 horas (ANC ligado)",
      Conectividade: "Bluetooth 5.4 + USB-C Audio",
      Drivers: "40mm Titânio",
      Peso: "265g",
      Garantia: "12 meses Brasil",
    },
    featured: true,
    active: true,
  },
  {
    id: "27000000-0000-4000-8000-000000000002",
    slug: "smartwatch-titan-chrono-amoled",
    sku: "S27-WRB-002",
    name: "Smartwatch Titan Chrono AMOLED",
    short_description:
      'Caixa em titânio grau 5, tela safira AMOLED LTPO 1.43", GPS dupla frequência e 14 dias de autonomia.',
    description:
      "Construído em titânio escovado com vidro de safira resistente a riscos, o Titan Chrono entrega monitoramento contínuo de frequência cardíaca, oxigenação, sono avançado e mais de 120 modos esportivos com resistência 5 ATM.",
    category: "Wearables",
    price_cents: 184900,
    compare_at_price_cents: 209900,
    currency: "BRL",
    stock_quantity: 18,
    image_url: "/products/smartwatch-titan.jpg",
    specs: {
      Tela: '1.43" AMOLED LTPO Safira',
      Caixa: "Titânio Grau 5 (45mm)",
      Bateria: "Até 14 dias",
      Resistência: "5 ATM / IP68",
      GPS: "Dual-Band L1+L5",
    },
    featured: true,
    active: true,
  },
  {
    id: "27000000-0000-4000-8000-000000000003",
    slug: "teclado-mecanico-tactile-75-wireless",
    sku: "S27-PER-003",
    name: "Teclado Mecânico Tactile 75% Wireless",
    short_description:
      "Chassi CNC em alumínio anodizado, gasket mount silencioso, hot-swap e tri-mode sem fio.",
    description:
      "Digitação precisa com acústica refinada. O Tactile 75% traz keycaps PBT double-shot, switches táteis pré-lubrificados de fábrica, conexão 2.4GHz de baixa latência, Bluetooth 5.3 para até 3 dispositivos e bateria interna de 4.000mAh.",
    category: "Periféricos",
    price_cents: 68900,
    compare_at_price_cents: 79900,
    currency: "BRL",
    stock_quantity: 35,
    image_url: "/products/teclado-tactile-75.jpg",
    specs: {
      Layout: "75% Compacto (82 teclas)",
      Chassi: "Alumínio CNC Anodizado",
      Conexão: "2.4GHz / Bluetooth 5.3 / USB-C",
      Switches: "Tactile Linear Pro (Hot-Swap)",
      Bateria: "4.000mAh",
    },
    featured: true,
    active: true,
  },
  {
    id: "27000000-0000-4000-8000-000000000004",
    slug: "caixa-acustica-pulse-360",
    sku: "S27-AUD-004",
    name: "Caixa Acústica Pulse 360",
    short_description:
      "Som omnidirecional de 60W RMS, acabamento em tecido acústico tramado e dial superior em alumínio.",
    description:
      "Equilíbrio sonoro em qualquer ambiente. Com woofer dedicado de longo alcance, dois tweeters de seda e calibração acústica automática de ambiente, a Pulse 360 preenche salas médias e grandes com graves firmes e vocais cristalinos.",
    category: "Áudio",
    price_cents: 89900,
    compare_at_price_cents: null,
    currency: "BRL",
    stock_quantity: 15,
    image_url: "/products/caixa-pulse-360.jpg",
    specs: {
      Potência: "60W RMS (Classe D)",
      Conectividade: "Wi-Fi Dual-Band, AirPlay 2, BT 5.3",
      Resposta: "42Hz – 20kHz",
      Acabamento: "Tecido acústico + Alumínio",
      Voltagem: "Bivolt 100–240V",
    },
    featured: false,
    active: true,
  },
  {
    id: "27000000-0000-4000-8000-000000000005",
    slug: "carregador-gan-140w-multi-usb-c",
    sku: "S27-ENG-005",
    name: "Carregador GaN 140W Multi-Porta USB-C",
    short_description:
      "Tecnologia Nitreto de Gálio 140W PD 3.1, 4 portas USB-C inteligentes e cabo trançado 240W incluso.",
    description:
      "Alimente notebook, tablet e smartphone simultaneamente com eficiência térmica superior. O circuito GaN de terceira geração distribui potência de forma dinâmica até 140W em uma única porta com proteção contra surto, sobrecarga e superaquecimento.",
    category: "Energia",
    price_cents: 34900,
    compare_at_price_cents: 39900,
    currency: "BRL",
    stock_quantity: 50,
    image_url: "/products/carregador-gan-140w.jpg",
    specs: {
      "Potência Máx.": "140W USB-C PD 3.1",
      Portas: "4x USB-C",
      "Cabo Incluso": "USB-C trançado 2m (240W)",
      Proteções: "OVP / OCP / OTP / Curto",
      Padrão: "Tomada NBR 14136 (BR)",
    },
    featured: false,
    active: true,
  },
  {
    id: "27000000-0000-4000-8000-000000000006",
    slug: "monitor-ultrawide-34-qhd-144hz-pro",
    sku: "S27-MON-006",
    name: 'Monitor Ultrawide 34" QHD 144Hz Pro',
    short_description:
      "Painel IPS Curvo 3440×1440, 98% DCI-P3, taxa de 144Hz e hub USB-C com Power Delivery de 90W.",
    description:
      "Produtividade sem divisões e fidelidade de cor calibrada de fábrica (Delta E < 2). Com um único cabo USB-C você transmite vídeo 144Hz, dados e carrega seu notebook até 90W, apoiado por base ergonômica em alumínio com ajuste de altura e inclinação.",
    category: "Monitores",
    price_cents: 279900,
    compare_at_price_cents: 319900,
    currency: "BRL",
    stock_quantity: 9,
    image_url: "/products/monitor-ultrawide-34.jpg",
    specs: {
      Resolução: "3440 × 1440 (UWQHD)",
      "Taxa de Atualização": "144Hz / 1ms GtG",
      Cores: "98% DCI-P3 / Delta E < 2",
      "USB-C Hub": "90W PD + 2x HDMI 2.1 + DP 1.4",
      Garantia: "24 meses Brasil",
    },
    featured: true,
    active: true,
  },
];

export function formatBrlFromCents(cents: number): string {
  return new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  }).format(cents / 100);
}

export function centsToDecimalString(cents: number): string {
  if (!Number.isInteger(cents) || cents < 0) {
    throw new Error("Valor em centavos inválido.");
  }
  return (cents / 100).toFixed(2);
}

export function decimalStringToCents(value: string | undefined | null): number {
  if (!value) return 0;
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed * 100);
}

export function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

export function isValidCpf(raw: string): boolean {
  const cpf = digitsOnly(raw);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) {
    return false;
  }

  let sum = 0;
  for (let i = 0; i < 9; i += 1) {
    sum += Number(cpf[i]) * (10 - i);
  }
  let remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  if (remainder !== Number(cpf[9])) return false;

  sum = 0;
  for (let i = 0; i < 10; i += 1) {
    sum += Number(cpf[i]) * (11 - i);
  }
  remainder = (sum * 10) % 11;
  if (remainder === 10) remainder = 0;
  return remainder === Number(cpf[10]);
}

export function isValidCnpj(raw: string): boolean {
  const cnpj = digitsOnly(raw);
  if (cnpj.length !== 14 || /^(\d)\1{13}$/.test(cnpj)) {
    return false;
  }

  const calcDigit = (base: string, weights: number[]) => {
    const sum = base
      .split("")
      .reduce((acc, digit, idx) => acc + Number(digit) * weights[idx], 0);
    const mod = sum % 11;
    return mod < 2 ? 0 : 11 - mod;
  };

  const firstDigit = calcDigit(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  if (firstDigit !== Number(cnpj[12])) return false;

  const secondDigit = calcDigit(cnpj.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return secondDigit === Number(cnpj[13]);
}
