import type {
  RiskAnalysisListResponse,
  RiskAnalysisRecord,
  RiskComparisonResponse,
  RiskReportFormat,
} from '@/types/report'
import type {
  RiskAnalyzeRequest,
  RiskCompleteness,
  RiskSeverity,
} from '@/types/risk'

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api').replace(/\/+$/, '')

const EXPECTED_CONTENT_TYPE: Record<RiskReportFormat, string> = {
  json: 'application/json',
  csv: 'text/csv',
  md: 'text/markdown',
}

export class ReportsApiError extends Error {
  readonly status: number

  constructor(message: string, status: number) {
    super(message)
    this.name = 'ReportsApiError'
    this.status = status
  }
}

function isJsonContentType(contentType: string): boolean {
  return contentType.toLowerCase().includes('application/json')
}

async function parseErrorMessage(response: Response, fallback: string): Promise<string> {
  const contentType = response.headers.get('content-type') ?? ''
  let message =
    response.status === 503
      ? 'Serviço de relatórios temporariamente indisponível. Tente novamente.'
      : fallback

  if (isJsonContentType(contentType)) {
    try {
      const payload = (await response.json()) as { message?: string | string[] }
      if (Array.isArray(payload.message) && payload.message.length > 0) {
        message = payload.message.join('; ')
      } else if (typeof payload.message === 'string' && payload.message.trim().length > 0) {
        message =
          response.status === 503 && payload.message === 'Database service temporarily unavailable'
            ? 'Serviço de banco de dados temporariamente indisponível. Tente novamente.'
            : payload.message
      }
    } catch {
      // Keep fallback message
    }
  }
  return message
}

function extractFilename(contentDisposition: string | null, fallback: string): string {
  if (!contentDisposition) return fallback
  const match = /filename\*=UTF-8''([^;\s]+)|filename="([^"]+)"|filename=([^;\s]+)/i.exec(
    contentDisposition,
  )
  const raw = match?.[1] ?? match?.[2] ?? match?.[3]
  if (!raw) return fallback
  try {
    const decoded = decodeURIComponent(raw).trim()
    return decoded.length > 0 ? decoded : fallback
  } catch {
    return raw.trim() || fallback
  }
}

export async function createRiskAnalysis(
  payload: RiskAnalyzeRequest,
  signal?: AbortSignal,
): Promise<RiskAnalysisRecord> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/risk/analyses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify(payload),
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ReportsApiError(
      'Não foi possível conectar à API para executar e salvar a análise de risco.',
      503,
    )
  }

  if (!response.ok) {
    throw new ReportsApiError(
      await parseErrorMessage(response, `Falha ao executar análise de risco (HTTP ${response.status}).`),
      response.status,
    )
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new ReportsApiError(
      'Resposta inesperada da API ao salvar análise de risco (esperado JSON).',
      response.status,
    )
  }

  const data = (await response.json()) as Partial<RiskAnalysisRecord>
  if (!data || typeof data.id !== 'string' || !data.summary || !Array.isArray(data.layers) || !data.evidences) {
    throw new ReportsApiError('Resposta de análise persistida inválida.', response.status)
  }
  return data as RiskAnalysisRecord
}

export interface FetchRiskAnalysesParams {
  areaId?: string
  severity?: RiskSeverity
  completeness?: RiskCompleteness
  from?: string
  to?: string
  limit?: number
  offset?: number
}

export async function fetchRiskAnalyses(
  params: FetchRiskAnalysesParams = {},
  signal?: AbortSignal,
): Promise<RiskAnalysisListResponse> {
  const search = new URLSearchParams()
  if (params.areaId) search.set('areaId', params.areaId)
  if (params.severity) search.set('severity', params.severity)
  if (params.completeness) search.set('completeness', params.completeness)
  if (params.from) search.set('from', params.from)
  if (params.to) search.set('to', params.to)
  if (params.limit !== undefined) search.set('limit', String(params.limit))
  if (params.offset !== undefined) search.set('offset', String(params.offset))

  const qs = search.toString()
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/risk/analyses${qs ? `?${qs}` : ''}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ReportsApiError('Não foi possível conectar à API para carregar o histórico.', 503)
  }

  if (!response.ok) {
    throw new ReportsApiError(
      await parseErrorMessage(response, `Falha ao carregar histórico (HTTP ${response.status}).`),
      response.status,
    )
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new ReportsApiError(
      'Resposta inesperada da API ao carregar histórico (esperado JSON).',
      response.status,
    )
  }

  const data = (await response.json()) as Partial<RiskAnalysisListResponse>
  if (!data || !Array.isArray(data.items) || typeof data.totalCount !== 'number') {
    throw new ReportsApiError('Resposta do histórico de análises inválida.', response.status)
  }
  return data as RiskAnalysisListResponse
}

export async function fetchRiskAnalysisById(
  id: string,
  signal?: AbortSignal,
): Promise<RiskAnalysisRecord> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/risk/analyses/${encodeURIComponent(id)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ReportsApiError('Não foi possível conectar à API para abrir o snapshot.', 503)
  }

  if (!response.ok) {
    throw new ReportsApiError(
      await parseErrorMessage(response, `Falha ao abrir análise salva (HTTP ${response.status}).`),
      response.status,
    )
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new ReportsApiError(
      'Resposta inesperada da API ao abrir snapshot (esperado JSON).',
      response.status,
    )
  }

  const data = (await response.json()) as Partial<RiskAnalysisRecord>
  if (!data || typeof data.id !== 'string' || !data.summary || !Array.isArray(data.layers) || !data.evidences) {
    throw new ReportsApiError('Snapshot de análise inválido.', response.status)
  }
  return data as RiskAnalysisRecord
}

export async function compareRiskAnalyses(
  baseId: string,
  targetId: string,
  signal?: AbortSignal,
): Promise<RiskComparisonResponse> {
  const search = new URLSearchParams({ baseId, targetId })
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/risk/analyses/compare?${search.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ReportsApiError('Não foi possível conectar à API para comparar análises.', 503)
  }

  if (!response.ok) {
    throw new ReportsApiError(
      await parseErrorMessage(response, `Falha ao comparar análises (HTTP ${response.status}).`),
      response.status,
    )
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!isJsonContentType(contentType)) {
    throw new ReportsApiError(
      'Resposta inesperada da API na comparação de análises (esperado JSON).',
      response.status,
    )
  }

  const data = (await response.json()) as Partial<RiskComparisonResponse>
  if (!data || !data.base || !data.target || !data.summaryDelta || !Array.isArray(data.layerDeltas)) {
    throw new ReportsApiError('Resposta de comparação de análises inválida.', response.status)
  }
  return data as RiskComparisonResponse
}

export async function downloadRiskReport(
  id: string,
  format: RiskReportFormat,
  signal?: AbortSignal,
): Promise<{ filename: string; contentType: string; blob: Blob }> {
  const expectedType = EXPECTED_CONTENT_TYPE[format]
  let response: Response
  try {
    response = await fetch(
      `${API_BASE_URL}/risk/analyses/${encodeURIComponent(id)}/report?format=${format}`,
      {
        method: 'GET',
        headers: { Accept: expectedType },
        signal,
      },
    )
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ReportsApiError('Não foi possível conectar à API para exportar o relatório.', 503)
  }

  if (!response.ok) {
    throw new ReportsApiError(
      await parseErrorMessage(response, `Falha ao exportar relatório (HTTP ${response.status}).`),
      response.status,
    )
  }

  const contentType = response.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().includes(expectedType)) {
    throw new ReportsApiError(
      `Formato inesperado retornado pela API (esperado ${expectedType}).`,
      response.status,
    )
  }

  const fallbackFilename = `agrorisk-relatorio-${id.slice(0, 8)}.${format}`
  const filename = extractFilename(response.headers.get('content-disposition'), fallbackFilename)
  const blob = await response.blob()
  return { filename, contentType, blob }
}

export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  document.body.append(anchor)
  anchor.click()
  anchor.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function deleteRiskAnalysis(
  id: string,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response
  try {
    response = await fetch(`${API_BASE_URL}/risk/analyses/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      signal,
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new ReportsApiError('Não foi possível conectar à API para excluir a análise.', 503)
  }

  if (!response.ok && response.status !== 204) {
    throw new ReportsApiError(
      await parseErrorMessage(response, `Falha ao excluir análise (HTTP ${response.status}).`),
      response.status,
    )
  }
}
