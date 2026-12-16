export type Lang = "zh" | "en";
export type SourceType = "sample" | "bilibili" | "upload" | "youtube";
export type BackendType = "rule" | "semantic" | "openai" | "hf" | "vllm";

export interface HealthCapabilities {
  multitrack?: boolean;
  youtube_keyless?: boolean;
  youtube_server_key?: boolean;
  youtube_api?: boolean;
  batch?: boolean;
  batch_stream?: boolean;
  corpus_discover?: boolean;
}

export interface BatchProgressEvent {
  phase: "init" | "fetch" | "discover" | "score" | "aggregate";
  done: number;
  total: number;
  ok: number;
  failed: number;
  current_title?: string;
  status?: "ok" | "error" | "running";
}

export interface HealthResponse {
  status: string;
  version: string;
  backends: BackendType[];
  gpu_available: boolean;
  server_api_key?: boolean;
  capabilities?: HealthCapabilities;
}

export interface PreflightStep {
  id: "source" | "service" | "mode";
  ok: boolean;
  checking?: boolean;
  label: string;
}

export interface PreflightReport {
  ready: boolean;
  steps: PreflightStep[];
  blockerMessage: string | null;
  actionLabel: string | null;
  actionTab: "universal" | "service" | "custom" | null;
}

export interface SamplePreset {
  id: string;
  bvid: string;
  title_zh: string;
  title_en: string;
  category_zh: string;
  category_en: string;
}

export interface TaxonomyPreset {
  id: string;
  name: string;
  description: string;
  labels: string[];
  default_label: string;
  colors: Record<string, string>;
  descriptions: Record<string, string>;
  examples: Record<string, string[]>;
}

export interface PresetsResponse {
  samples: SamplePreset[];
  taxonomies: TaxonomyPreset[];
  models: string[];
}

export interface CustomTaxonomyRow {
  label: string;
  description: string;
  examples: string;
  color: string;
  is_default?: boolean;
  estimated_hits?: number;
  estimated_ratio?: number;
  sample_quotes?: string[];
}

export interface DiscoveredCategoryItem {
  label: string;
  description: string;
  examples: string[];
  color: string;
  estimated_hits: number;
  estimated_ratio: number;
  sample_quotes: string[];
  is_default: boolean;
}

export interface DiscoverResponse {
  name: string;
  description: string;
  lang: "zh" | "en";
  engine: BackendType;
  embedding_model?: string | null;
  sample_size: number;
  total_comments: number;
  default_label: string;
  categories: DiscoveredCategoryItem[];
  unmatched_quotes: string[];
  yaml: string;
  elapsed_sec?: number;
  source?: {
    title: string;
    source_type: SourceType;
    source_ref: string;
    source_format: string;
  };
}

export interface BinSampleComment {
  time_str: string;
  text: string;
  label: string;
}

export interface PeakItem {
  bin_index: number;
  time_label: string;
  start_sec: number;
  dominant_label: string;
  dominant_count: number;
  total_count: number;
  quotes: string[];
}

export interface SparsityInfo {
  n_bins: number;
  total_items: number;
  mean_per_bin: number;
  non_empty_ratio: number;
  is_sparse: boolean;
  warnings: string[];
}

export interface DistributionItem {
  label: string;
  count: number;
  ratio: number;
  color: string;
  is_default: boolean;
}

export interface CommentItem {
  index: number;
  sec: number;
  time_str: string;
  text: string;
  label: string;
  bin_index: number;
  probs?: Record<string, number>;
}

export interface HeatmapBinItem {
  start_time: number;
  end_time: number;
  value: number;
}

export interface HeatmapPayload {
  bin_values: number[];
  raw: HeatmapBinItem[];
  active_backdrop: "count" | "heatmap";
}

export interface ChapterMarkerItem {
  start_time: number;
  end_time: number;
  title: string;
  bin_index: number;
  progress_pct: number;
}

export interface AlignmentSummary {
  total_untimestamped: number;
  aligned_count: number;
  unaligned_count: number;
  aligned_ratio: number;
  theta: number;
  margin: number;
  window_sec: number;
  model_id?: string | null;
}

export interface ComparisonTrackPayload {
  track_name: string;
  total: number;
  totals: number[];
  counts: Record<string, number[]>;
  proportions: Record<string, number[]>;
}

export interface AnalyzeResponse {
  meta: {
    title: string;
    source_type: SourceType;
    source_ref: string;
    source_format: string;
    total: number;
    duration_sec: number;
    duration_str: string;
    bin_sec: number;
    auto_bin: boolean;
    relative_progress: boolean;
    backend: BackendType;
    model_name: string | null;
    elapsed_sec: number;
    taxonomy: {
      id: string;
      name: string;
      labels: string[];
      default_label: string;
      colors: Record<string, string>;
    };
  };
  timeline: {
    n_bins: number;
    starts: number[];
    axis_labels: string[];
    totals: number[];
    counts: Record<string, number[]>;
    proportions: Record<string, number[]>;
    bin_samples: BinSampleComment[][];
  };
  peaks: PeakItem[];
  summary_markdown: string;
  sparsity: SparsityInfo;
  distribution: DistributionItem[];
  comments: CommentItem[];
  manifest: Record<string, unknown>;
  comparison_track?: ComparisonTrackPayload;
  heatmap?: HeatmapPayload;
  chapters?: ChapterMarkerItem[];
  alignment_summary?: AlignmentSummary;
  backdrop_mode?: "count" | "heatmap";
}

export interface CompareVideoSlot {
  id: string;
  color: string;
  result: AnalyzeResponse;
}

export interface CompareInputDraft {
  id: string;
  sourceType: "url" | "sample" | "upload";
  url: string;
  sampleId: string;
  file: File | null;
}

export interface BatchVideoItem {
  index: number;
  status: "ok" | "error";
  title: string;
  platform: SourceType;
  source_ref: string;
  source_format: string | null;
  total: number;
  duration_sec: number;
  duration_str: string;
  counts: Record<string, number>;
  ratios: Record<string, number>;
  dominant_label: string;
  dominant_pct: number;
  peak_progress_pct: number;
  peak_time_label: string;
  peak_quote: string;
  series: Record<string, number[]>;
  error: string | null;
}

export interface BatchSeriesStats {
  mean: number[];
  std: number[];
  p25: number[];
  p75: number[];
}

export interface BatchCorpusAggregate {
  n_total: number;
  n_succeeded: number;
  n_failed: number;
  total_comments: number;
  platform_breakdown: Record<string, number>;
  n_bins: number;
  progress_labels: string[];
  mean_ratios: Record<string, number>;
  dominant_label: string;
  dominant_pct: number;
  peak_progress_label: string;
  series: Record<string, BatchSeriesStats>;
}

export interface BatchAnalyzeResponse {
  meta: {
    taxonomy: {
      id: string;
      name: string;
      labels: string[];
      default_label: string;
      colors: Record<string, string>;
    };
    backend: BackendType;
    elapsed_sec: number;
  };
  corpus_aggregate: BatchCorpusAggregate;
  videos: BatchVideoItem[];
  discovered_taxonomy?: DiscoverResponse | null;
  manifest: Record<string, unknown>;
}
