import {
  AlertTriangle,
  CheckCircle2,
  Compass,
  Crosshair,
  Loader2,
  Maximize2,
  Pencil,
  PenTool,
  RefreshCw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  CANONICAL_CAR_CODE_REGEX,
  MAX_GEOJSON_BYTES,
  extractGeoJsonPolygon,
} from '@/lib/areas-api'
import type {
  AreaFeature,
  AreaGeometryInput,
  AreaOrigin,
  AreaPreviewFeature,
  CoverageInfo,
  CreateAreaPayload,
  UpdateAreaPayload,
} from '@/types/area'
import type { BBox } from '@/types/municipality'

const areaHaFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

const areaKm2Format = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
})

const pctFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 2,
})

const coordFormat = new Intl.NumberFormat('pt-BR', {
  minimumFractionDigits: 4,
  maximumFractionDigits: 4,
})

const ORIGIN_LABELS: Record<AreaOrigin, string> = {
  drawn: 'Desenhada',
  imported: 'Importada',
  car_official: 'CAR oficial',
}

const ORIGIN_BADGE_CLASSES: Record<AreaOrigin, string> = {
  drawn: 'bg-amber-100 text-amber-900 border-amber-300',
  imported: 'bg-orange-100 text-orange-900 border-orange-300',
  car_official: 'bg-blue-100 text-blue-900 border-blue-300',
}

function CoverageBanner({ coverage }: { coverage: CoverageInfo }) {
  const isFull = coverage.status === 'full'
  const Icon = isFull ? CheckCircle2 : AlertTriangle
  const tone = isFull
    ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
    : coverage.status === 'partial'
      ? 'border-amber-300 bg-amber-50 text-amber-950'
      : 'border-red-200 bg-red-50 text-red-900'

  return (
    <div role={isFull ? 'status' : 'alert'} className={`rounded-md border px-2.5 py-2 text-xs ${tone}`}>
      <p className="flex items-start gap-1.5 font-semibold">
        <Icon className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
        <span>
          {isFull
            ? 'Cobertura territorial completa'
            : coverage.status === 'partial'
              ? `Cobertura parcial (${pctFormat.format(coverage.coveragePercentage)}%)`
              : 'Fora da cobertura territorial'}
        </span>
      </p>
      <p className="mt-1 leading-snug opacity-90">{coverage.message}</p>
    </div>
  )
}

export type DraftState = {
  draftId: string
  mode: 'create' | 'edit'
  editingId?: string
  initialOrigin: AreaOrigin
  initialName?: string
  initialCarCode?: string | null
  detectedCarCode?: string | null
  initialSourceName?: string | null
  initialNotes?: string | null
  geometry: AreaGeometryInput
  geometryChanged: boolean
  preview: AreaPreviewFeature | null
  isPreviewLoading: boolean
  previewError: string | null
}

type AreasPanelProps = {
  areas: AreaFeature[]
  originFilter: AreaOrigin | 'all'
  onOriginFilterChange: (value: AreaOrigin | 'all') => void
  searchQuery: string
  onSearchChange: (value: string) => void
  selectedArea: AreaFeature | null
  onSelectArea: (feature: AreaFeature) => void
  onClearSelection: () => void
  onFocusBounds: (bbox: BBox) => void
  isLoading: boolean
  errorMessage: string | null
  onRetry: () => void
  isDrawing: boolean
  drawVertexCount: number
  onStartDrawing: () => void
  onCancelDrawing: () => void
  onFinishDrawing: () => void
  onUndoVertex: () => void
  onAddCenterVertex: () => void
  onStartImport: (
    geometry: AreaGeometryInput,
    meta: { suggestedName: string | null; suggestedCarCode: string | null; sourceLabel: string },
  ) => void
  draft: DraftState | null
  isSaving: boolean
  saveError: string | null
  onCancelDraft: () => void
  onReplaceDraftGeometry: (geometry: AreaGeometryInput, sourceLabel: string) => void
  onStartEdit: (feature: AreaFeature) => void
  onSaveCreate: (draftId: string, payload: CreateAreaPayload) => void
  onSaveUpdate: (draftId: string, id: string, payload: UpdateAreaPayload) => void
  onDeleteArea: (id: string) => void
  onAnalyzeAreaRisk?: (area: AreaFeature) => void
}

function GeoJsonInputBox({
  idPrefix,
  onLoad,
  onClose,
}: {
  idPrefix: string
  onLoad: (raw: string, sourceLabel: string) => void
  onClose: () => void
}) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [pasteText, setPasteText] = useState('')
  const [importError, setImportError] = useState<string | null>(null)

  function handleTryLoad(raw: string, label: string) {
    try {
      extractGeoJsonPolygon(raw)
      setImportError(null)
      setPasteText('')
      onLoad(raw, label)
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Erro ao interpretar GeoJSON.')
    }
  }

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (file.size > MAX_GEOJSON_BYTES) {
      setImportError('O arquivo excede o limite de 512 KB.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        handleTryLoad(reader.result, file.name)
      }
    }
    reader.onerror = () => setImportError('Não foi possível ler o arquivo selecionado.')
    reader.readAsText(file, 'utf-8')
  }

  return (
    <div className="space-y-2 rounded-md border border-border bg-white p-2.5 text-xs">
      <input
        ref={fileInputRef}
        id={`${idPrefix}-file`}
        name={`${idPrefix}File`}
        type="file"
        accept=".geojson,.json,application/geo+json,application/json"
        className="hidden"
        onChange={handleFileChange}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="w-full text-xs"
        onClick={() => fileInputRef.current?.click()}
      >
        <Upload className="size-3.5" aria-hidden="true" />
        Selecionar .geojson / .json
      </Button>
      <div className="space-y-1">
        <label htmlFor={`${idPrefix}-paste`} className="text-[11px] text-muted-foreground">
          Ou cole GeoJSON (máx. 512 KB • até 10.000 vértices):
        </label>
        <textarea
          id={`${idPrefix}-paste`}
          name={`${idPrefix}Paste`}
          rows={3}
          maxLength={MAX_GEOJSON_BYTES}
          value={pasteText}
          onChange={(event) => setPasteText(event.target.value)}
          placeholder='{"type":"Polygon","coordinates":[...]}'
          className="w-full rounded border border-border px-2 py-1 font-mono text-[11px] focus:border-primary focus:outline-none"
        />
      </div>
      {importError && (
        <p role="alert" className="text-[11px] text-destructive">
          {importError}
        </p>
      )}
      <div className="flex gap-1.5">
        <Button
          type="button"
          size="sm"
          className="h-7 flex-1 text-xs"
          disabled={!pasteText.trim()}
          onClick={() => handleTryLoad(pasteText, 'GeoJSON colado')}
        >
          Carregar geometria
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-7 text-xs" onClick={onClose}>
          Fechar
        </Button>
      </div>
    </div>
  )
}

function DraftForm({
  draft,
  isSaving,
  saveError,
  onCancelDraft,
  onReplaceDraftGeometry,
  onSaveCreate,
  onSaveUpdate,
}: {
  draft: DraftState
  isSaving: boolean
  saveError: string | null
  onCancelDraft: () => void
  onReplaceDraftGeometry: (geometry: AreaGeometryInput, sourceLabel: string) => void
  onSaveCreate: (draftId: string, payload: CreateAreaPayload) => void
  onSaveUpdate: (draftId: string, id: string, payload: UpdateAreaPayload) => void
}) {
  const [name, setName] = useState(draft.initialName ?? '')
  const [origin, setOrigin] = useState<AreaOrigin>(draft.initialOrigin)
  const [carCode, setCarCode] = useState(draft.initialCarCode ?? '')
  const [sourceName, setSourceName] = useState(draft.initialSourceName ?? '')
  const [notes, setNotes] = useState(draft.initialNotes ?? '')
  const [localError, setLocalError] = useState<string | null>(null)
  const [showReplaceGeom, setShowReplaceGeom] = useState(false)

  const allowCarClassification = draft.initialOrigin !== 'drawn'

  function handleOriginChange(nextOrigin: AreaOrigin) {
    setOrigin(nextOrigin)
    if (nextOrigin !== 'car_official') {
      setCarCode('')
    } else if (!sourceName.trim() || sourceName.trim() === 'GeoJSON colado') {
      setSourceName('')
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setLocalError('Informe um nome para a área ou imóvel.')
      return
    }
    const normalizedCar = origin === 'car_official' ? carCode.trim().toUpperCase() : ''
    const trimmedSource = sourceName.trim()
    if (origin === 'car_official') {
      if (!normalizedCar) {
        setLocalError('Informe o código oficial do CAR para registros classificados como CAR oficial.')
        return
      }
      if (!CANONICAL_CAR_CODE_REGEX.test(normalizedCar)) {
        setLocalError('Código CAR inválido. Use o formato UF-0000000-XXXXXXXX.')
        return
      }
      if (!trimmedSource) {
        setLocalError('Informe a fonte oficial do perímetro (ex.: SICAR / consulta.car.gov.br).')
        return
      }
    }
    setLocalError(null)

    if (draft.mode === 'create') {
      onSaveCreate(draft.draftId, {
        name: trimmedName,
        origin,
        carCode: origin === 'car_official' ? normalizedCar : null,
        sourceName: trimmedSource || null,
        notes: notes.trim() || null,
        geometry: draft.geometry,
      })
      return
    }

    if (draft.editingId) {
      const payload: UpdateAreaPayload = {
        name: trimmedName,
        origin,
        carCode: origin === 'car_official' ? normalizedCar : null,
        sourceName: trimmedSource || null,
        notes: notes.trim() || null,
      }
      if (draft.geometryChanged) {
        payload.geometry = draft.geometry
      }
      onSaveUpdate(draft.draftId, draft.editingId, payload)
    }
  }

  const mustBlockForPreview =
    (draft.mode === 'create' || draft.geometryChanged) &&
    (draft.isPreviewLoading || Boolean(draft.previewError))

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 border-b border-border bg-[#eef3ea] p-4 text-xs"
      aria-label={draft.mode === 'create' ? 'Salvar nova área ou imóvel' : 'Editar área ou imóvel'}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-primary">
          {draft.mode === 'create' ? 'Nova área / imóvel' : 'Editar área / imóvel'}
        </h3>
        <button
          type="button"
          disabled={isSaving}
          onClick={onCancelDraft}
          aria-label="Cancelar edição"
          className="rounded p-1 text-muted-foreground hover:bg-white/70 hover:text-foreground disabled:opacity-50"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </div>

      {draft.isPreviewLoading && (
        <div className="flex items-center gap-2 rounded-md border border-border bg-white px-2.5 py-2 text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin text-primary" aria-hidden="true" />
          Validando geometria e cobertura no PostGIS...
        </div>
      )}

      {draft.previewError && (
        <div role="alert" className="rounded-md border border-destructive/40 bg-white px-2.5 py-2 text-destructive">
          {draft.previewError}
        </div>
      )}

      {draft.preview && (
        <div className="space-y-2 rounded-md border border-border bg-white p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted-foreground">
              Área geodésica {draft.mode === 'edit' && !draft.geometryChanged ? '(preservada)' : ''}
            </span>
            <strong className="tabular-nums text-foreground">
              {areaHaFormat.format(draft.preview.properties.areaHa)} ha
            </strong>
          </div>
          <CoverageBanner coverage={draft.preview.properties.coverage} />
          {draft.preview.properties.municipalities.length > 0 && (
            <div>
              <p className="font-medium text-foreground">Municípios intersectados:</p>
              <ul className="mt-1 space-y-0.5 text-[11px] text-muted-foreground">
                {draft.preview.properties.municipalities.map((m) => (
                  <li key={m.ibgeCode} className="flex justify-between gap-2 tabular-nums">
                    <span className="truncate">
                      {m.name} ({m.stateAbbr})
                    </span>
                    <span className="shrink-0">
                      {areaHaFormat.format(m.intersectionAreaHa)} ha ({pctFormat.format(m.percentageOfArea)}%)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {draft.mode === 'edit' && (
        <div className="space-y-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 w-full text-xs"
            onClick={() => setShowReplaceGeom((open) => !open)}
          >
            <Upload className="size-3.5" aria-hidden="true" />
            {draft.geometryChanged
              ? 'Substituir novamente o perímetro'
              : 'Substituir perímetro (GeoJSON)'}
          </Button>
          {showReplaceGeom && (
            <GeoJsonInputBox
              idPrefix="area-replace"
              onClose={() => setShowReplaceGeom(false)}
              onLoad={(raw, label) => {
                const parsed = extractGeoJsonPolygon(raw)
                setShowReplaceGeom(false)
                onReplaceDraftGeometry(parsed.geometry, label)
              }}
            />
          )}
        </div>
      )}

      <div className="space-y-1">
        <label htmlFor="area-name" className="font-medium text-foreground">
          Nome *
        </label>
        <input
          id="area-name"
          name="areaName"
          type="text"
          required
          maxLength={120}
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Ex.: Fazenda Boa Vista"
          className="h-8 w-full rounded-md border border-border bg-white px-2.5 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="area-origin" className="font-medium text-foreground">
          Classificação / Origem *
        </label>
        <select
          id="area-origin"
          name="areaOrigin"
          value={origin}
          disabled={!allowCarClassification}
          onChange={(event) => handleOriginChange(event.target.value as AreaOrigin)}
          className="h-8 w-full rounded-md border border-border bg-white px-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none disabled:bg-muted"
        >
          {!allowCarClassification ? (
            <option value="drawn">Área de interesse desenhada</option>
          ) : (
            <>
              <option value="imported">Área de interesse importada (GeoJSON)</option>
              <option value="car_official">Imóvel cadastrado no CAR oficial</option>
            </>
          )}
        </select>
        <p className="text-[11px] text-muted-foreground">
          {!allowCarClassification
            ? 'Polígonos desenhados manualmente são sempre áreas de interesse (não equivalem ao CAR oficial).'
            : 'Perímetros genéricos permanecem como importados; use CAR oficial somente com código e fonte verificáveis do SICAR.'}
        </p>
      </div>

      {allowCarClassification && draft.detectedCarCode && origin !== 'car_official' && (
        <button
          type="button"
          onClick={() => {
            setOrigin('car_official')
            setCarCode(draft.detectedCarCode ?? '')
            if (!sourceName.trim() || sourceName.trim() === 'GeoJSON colado') {
              setSourceName('')
            }
          }}
          className="w-full rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-left text-[11px] font-medium text-blue-900 hover:bg-blue-100"
        >
          Código detectado no arquivo ({draft.detectedCarCode}). Clique para classificar como CAR oficial e confirmar a fonte.
        </button>
      )}

      {origin === 'car_official' && (
        <div className="space-y-1">
          <label htmlFor="area-car-code" className="font-medium text-foreground">
            Código do CAR (canônico) *
          </label>
          <input
            id="area-car-code"
            name="areaCarCode"
            type="text"
            required
            maxLength={80}
            value={carCode}
            onChange={(event) => setCarCode(event.target.value)}
            placeholder="Ex.: RO-1100205-ABCD1234EFGH5678"
            className="h-8 w-full rounded-md border border-border bg-white px-2.5 text-sm tabular-nums focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
          />
        </div>
      )}

      <div className="space-y-1">
        <label htmlFor="area-source" className="font-medium text-foreground">
          Fonte {origin === 'car_official' ? '*' : '(opcional)'}
        </label>
        <input
          id="area-source"
          name="areaSource"
          type="text"
          required={origin === 'car_official'}
          maxLength={160}
          value={sourceName}
          onChange={(event) => setSourceName(event.target.value)}
          placeholder="Ex.: SICAR / consulta.car.gov.br"
          className="h-8 w-full rounded-md border border-border bg-white px-2.5 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="area-notes" className="font-medium text-foreground">
          Observações (opcional)
        </label>
        <textarea
          id="area-notes"
          name="areaNotes"
          rows={2}
          maxLength={2000}
          value={notes}
          onChange={(event) => setNotes(event.target.value)}
          placeholder="Contexto ou referência da geometria..."
          className="w-full rounded-md border border-border bg-white px-2.5 py-1.5 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
        />
      </div>

      {(localError || saveError) && (
        <p role="alert" className="rounded-md border border-destructive/30 bg-white px-2.5 py-1.5 text-destructive">
          {localError ?? saveError}
        </p>
      )}

      <div className="flex gap-2 pt-1">
        <Button
          type="submit"
          size="sm"
          disabled={isSaving || mustBlockForPreview}
          className="flex-1 bg-primary text-primary-foreground hover:bg-primary/90"
        >
          {isSaving && <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />}
          {draft.mode === 'create' ? 'Salvar área' : 'Salvar alterações'}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={isSaving} onClick={onCancelDraft}>
          Cancelar
        </Button>
      </div>
    </form>
  )
}

export function AreasPanel({
  areas,
  originFilter,
  onOriginFilterChange,
  searchQuery,
  onSearchChange,
  selectedArea,
  onSelectArea,
  onClearSelection,
  onFocusBounds,
  isLoading,
  errorMessage,
  onRetry,
  isDrawing,
  drawVertexCount,
  onStartDrawing,
  onCancelDrawing,
  onFinishDrawing,
  onUndoVertex,
  onAddCenterVertex,
  onStartImport,
  draft,
  isSaving,
  saveError,
  onCancelDraft,
  onReplaceDraftGeometry,
  onStartEdit,
  onSaveCreate,
  onSaveUpdate,
  onDeleteArea,
  onAnalyzeAreaRisk,
}: AreasPanelProps) {
  const [showImportBox, setShowImportBox] = useState(false)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-2.5 border-b border-border p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              Áreas e Imóveis Rurais
            </h2>
            <p className="text-xs text-muted-foreground">
              {isLoading
                ? 'Carregando áreas salvas...'
                : `${areas.length} ${areas.length === 1 ? 'registro exibido' : 'registros exibidos'}`}
            </p>
          </div>
        </div>

        <div className="flex gap-2">
          <Button
            type="button"
            size="sm"
            variant={isDrawing ? 'default' : 'outline'}
            className="flex-1 border-primary/40 text-xs"
            onClick={() => {
              if (!isDrawing) setShowImportBox(false)
              if (isDrawing) onCancelDrawing()
              else onStartDrawing()
            }}
          >
            <PenTool className="size-3.5" aria-hidden="true" />
            {isDrawing ? 'Cancelar desenho' : 'Desenhar'}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="flex-1 border-primary/40 text-xs text-primary"
            onClick={() => {
              if (isDrawing) onCancelDrawing()
              setShowImportBox((open) => !open)
            }}
          >
            <Upload className="size-3.5" aria-hidden="true" />
            Importar GeoJSON
          </Button>
        </div>

        <div className="relative">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <input
            id="area-search"
            name="areaSearch"
            type="search"
            value={searchQuery}
            onChange={(event) => onSearchChange(event.target.value)}
            maxLength={100}
            placeholder="Buscar por nome ou código CAR..."
            aria-label="Buscar área por nome ou código CAR"
            className="h-9 w-full rounded-lg border border-border bg-white pr-8 pl-9 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label="Limpar busca de áreas"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-1" role="group" aria-label="Filtrar por origem">
          {(
            [
              ['all', 'Todas'],
              ['drawn', 'Desenhadas'],
              ['imported', 'Importadas'],
              ['car_official', 'CAR oficial'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              onClick={() => onOriginFilterChange(value)}
              aria-pressed={originFilter === value}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                originFilter === value
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-white text-muted-foreground hover:bg-muted'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {isDrawing && (
          <div className="m-2 space-y-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-950">
            <p className="font-medium">
              Clique no mapa ou use o centro ({drawVertexCount} {drawVertexCount === 1 ? 'ponto' : 'pontos'}).
            </p>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                onClick={onAddCenterVertex}
              >
                <Crosshair className="size-3.5" aria-hidden="true" />
                Marcar centro
              </Button>
              <Button
                type="button"
                size="sm"
                className="h-7 flex-1 bg-amber-700 text-xs text-white hover:bg-amber-800"
                disabled={drawVertexCount < 3}
                onClick={onFinishDrawing}
              >
                Concluir
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 text-xs"
                disabled={drawVertexCount === 0}
                onClick={onUndoVertex}
              >
                Desfazer
              </Button>
            </div>
          </div>
        )}

        {showImportBox && (
          <div className="m-2">
            <GeoJsonInputBox
              idPrefix="area-geojson"
              onClose={() => setShowImportBox(false)}
              onLoad={(raw, sourceLabel) => {
                const parsed = extractGeoJsonPolygon(raw)
                setShowImportBox(false)
                onStartImport(parsed.geometry, {
                  suggestedName: parsed.suggestedName,
                  suggestedCarCode: parsed.suggestedCarCode,
                  sourceLabel,
                })
              }}
            />
          </div>
        )}

        {draft && (
          <DraftForm
            key={draft.draftId}
            draft={draft}
            isSaving={isSaving}
            saveError={saveError}
            onCancelDraft={onCancelDraft}
            onReplaceDraftGeometry={onReplaceDraftGeometry}
            onSaveCreate={onSaveCreate}
            onSaveUpdate={onSaveUpdate}
          />
        )}

        {!draft && selectedArea && (
          <section
            aria-label="Detalhes da área selecionada"
            className="space-y-3 border-b border-border bg-[#eef3ea] p-4 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-primary">
                  {selectedArea.properties.name}
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${ORIGIN_BADGE_CLASSES[selectedArea.properties.origin]}`}
                  >
                    {ORIGIN_LABELS[selectedArea.properties.origin]}
                  </span>
                  {selectedArea.properties.carCode && (
                    <span className="truncate rounded bg-white px-1.5 py-0.5 text-[10px] font-medium text-foreground tabular-nums">
                      CAR: {selectedArea.properties.carCode}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={onClearSelection}
                aria-label="Limpar seleção da área"
                className="rounded-md p-1 text-muted-foreground hover:bg-white/70 hover:text-foreground"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="grid grid-cols-2 gap-2">
              <div className="rounded-md border border-border/80 bg-white/85 px-2.5 py-1.5">
                <dt className="text-muted-foreground">Área (hectares)</dt>
                <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                  {areaHaFormat.format(selectedArea.properties.areaHa)} ha
                </dd>
              </div>
              <div className="rounded-md border border-border/80 bg-white/85 px-2.5 py-1.5">
                <dt className="text-muted-foreground">Área (km²)</dt>
                <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                  {areaKm2Format.format(selectedArea.properties.areaKm2)} km²
                </dd>
              </div>
              <div className="col-span-2 rounded-md border border-border/80 bg-white/85 px-2.5 py-1.5">
                <dt className="flex items-center gap-1 text-muted-foreground">
                  <Compass className="size-3" aria-hidden="true" />
                  Ponto de referência (Lat / Lng)
                </dt>
                <dd className="mt-0.5 font-medium text-foreground tabular-nums">
                  {coordFormat.format(selectedArea.properties.centroid[1])}°,{' '}
                  {coordFormat.format(selectedArea.properties.centroid[0])}°
                </dd>
              </div>
            </dl>

            <CoverageBanner coverage={selectedArea.properties.coverage} />

            {selectedArea.properties.municipalities.length > 0 && (
              <div className="rounded-md border border-border/80 bg-white/85 p-2.5">
                <p className="font-semibold text-foreground">Municípios intersectados</p>
                <ul className="mt-1 space-y-1 text-[11px]">
                  {selectedArea.properties.municipalities.map((m) => (
                    <li key={m.ibgeCode} className="flex items-center justify-between gap-2 tabular-nums">
                      <span className="truncate font-medium text-foreground">
                        {m.name} ({m.stateAbbr})
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {areaHaFormat.format(m.intersectionAreaHa)} ha • {pctFormat.format(m.percentageOfArea)}%
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {selectedArea.properties.sourceName && (
              <p className="text-[11px] text-muted-foreground">
                <strong>Fonte:</strong> {selectedArea.properties.sourceName}
              </p>
            )}
            {selectedArea.properties.notes && (
              <p className="text-[11px] text-muted-foreground">{selectedArea.properties.notes}</p>
            )}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                className="flex-1 bg-primary text-xs text-primary-foreground hover:bg-primary/90"
                onClick={() => onFocusBounds(selectedArea.bbox)}
              >
                <Maximize2 className="size-3.5" aria-hidden="true" />
                Enquadrar
              </Button>
              {onAnalyzeAreaRisk && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="border-rose-300 text-xs text-rose-800 hover:bg-rose-50"
                  onClick={() => onAnalyzeAreaRisk(selectedArea)}
                >
                  <ShieldAlert className="size-3.5" aria-hidden="true" />
                  Risco
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="text-xs"
                onClick={() => onStartEdit(selectedArea)}
              >
                <Pencil className="size-3.5" aria-hidden="true" />
                Editar
              </Button>
              {confirmDeleteId === selectedArea.properties.id ? (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  className="text-xs"
                  onClick={() => {
                    onDeleteArea(selectedArea.properties.id)
                    setConfirmDeleteId(null)
                  }}
                >
                  Confirmar
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="text-xs text-destructive hover:bg-destructive/10"
                  onClick={() => setConfirmDeleteId(selectedArea.properties.id)}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  Excluir
                </Button>
              )}
            </div>
          </section>
        )}

        <div className="p-2">
          {errorMessage ? (
            <div role="alert" className="m-2 space-y-2 rounded-lg border border-destructive/30 bg-white p-3 text-xs">
              <p className="font-semibold text-destructive">Erro ao carregar áreas</p>
              <p className="text-muted-foreground">{errorMessage}</p>
              <Button type="button" variant="outline" size="sm" onClick={onRetry}>
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Tentar novamente
              </Button>
            </div>
          ) : isLoading && areas.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
              <Loader2 className="size-5 animate-spin text-primary" aria-hidden="true" />
              <span>Consultando áreas no PostGIS...</span>
            </div>
          ) : areas.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted-foreground">
              Nenhuma área cadastrada. Use <strong>Desenhar</strong> ou{' '}
              <strong>Importar GeoJSON</strong> para começar.
            </div>
          ) : (
            <ul className="space-y-1" role="list">
              {areas.map((feature) => {
                const isSelected = selectedArea?.properties.id === feature.properties.id
                const needsWarning = feature.properties.coverage.status !== 'full'
                return (
                  <li key={feature.properties.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmDeleteId(null)
                        onSelectArea(feature)
                      }}
                      aria-current={isSelected ? 'true' : undefined}
                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left transition-colors ${
                        isSelected
                          ? 'bg-primary text-primary-foreground shadow-xs'
                          : 'text-foreground hover:bg-muted'
                      }`}
                    >
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5 text-sm font-medium">
                          <span className="truncate">{feature.properties.name}</span>
                          {needsWarning && (
                            <AlertTriangle
                              className={`size-3.5 shrink-0 ${
                                isSelected ? 'text-amber-200' : 'text-amber-600'
                              }`}
                              aria-label="Área fora ou parcialmente fora da cobertura territorial"
                            />
                          )}
                        </span>
                        <span
                          className={`block text-[11px] ${
                            isSelected ? 'text-primary-foreground/80' : 'text-muted-foreground'
                          }`}
                        >
                          {ORIGIN_LABELS[feature.properties.origin]}
                          {feature.properties.carCode ? ` • ${feature.properties.carCode}` : ''}
                        </span>
                      </span>
                      <span
                        className={`shrink-0 text-xs tabular-nums ${
                          isSelected ? 'text-primary-foreground/90' : 'text-muted-foreground'
                        }`}
                      >
                        {areaHaFormat.format(feature.properties.areaHa)} ha
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
