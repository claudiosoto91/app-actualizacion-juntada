import type { TeamMember } from '../types';
import type {
  ImportProfile,
  ParsedWorkbook,
  ProfileMatchResult,
  ProfileStructuralDiff,
  SavedSheetProfile,
  SheetImportConfig,
} from '../types/importer';
import { sanitizeFirestoreId } from './calculations';

const PROFILES_STORAGE_KEY = 'bonusticket_import_profiles_v1';

function normalizeKey(value: string): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function loadImportProfiles(): ImportProfile[] {
  try {
    const raw = localStorage.getItem(PROFILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (p): p is ImportProfile =>
        Boolean(p) &&
        typeof p === 'object' &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        Array.isArray(p.sheets)
    );
  } catch {
    return [];
  }
}

export function persistImportProfiles(profiles: ImportProfile[]): void {
  try {
    localStorage.setItem(PROFILES_STORAGE_KEY, JSON.stringify(profiles));
  } catch {
    // Ignore localStorage quota errors
  }
}

export function createProfileFromConfigs(params: {
  id?: string;
  name: string;
  description?: string;
  createdBy: TeamMember;
  workbook: ParsedWorkbook;
  sheetConfigs: Record<string, SheetImportConfig>;
  existingCreatedAt?: string;
}): ImportProfile {
  const now = new Date().toISOString();
  const sheets: SavedSheetProfile[] = [];
  for (const sheet of params.workbook.sheets) {
    const cfg = params.sheetConfigs[sheet.sheetName];
    if (!cfg) continue;
    sheets.push({
      sheetNamePattern: sheet.sheetName,
      target: cfg.enabled ? cfg.target : 'ignore',
      ...(cfg.defaultCompanyStatus ? { defaultCompanyStatus: cfg.defaultCompanyStatus } : {}),
      expectedHeaders: [...sheet.headers],
      columnMap: { ...cfg.columnMap },
      enabledFields: { ...cfg.enabledFields },
      matchRule: cfg.matchRule,
      updatePreference: cfg.updatePreference,
      statusEquivalences: { ...cfg.statusEquivalences },
    });
  }

  return {
    id: params.id || sanitizeFirestoreId('imp_prof'),
    name: params.name.trim(),
    description: params.description?.trim() || '',
    createdAt: params.existingCreatedAt || now,
    updatedAt: now,
    createdBy: params.createdBy,
    sheets,
  };
}

function headerOverlapScore(expectedHeaders: string[], actualHeaders: string[]): number {
  if (expectedHeaders.length === 0 || actualHeaders.length === 0) return 0;
  const actualSet = new Set(actualHeaders.map(normalizeKey).filter(Boolean));
  const expectedNorm = expectedHeaders.map(normalizeKey).filter(Boolean);
  if (expectedNorm.length === 0) return 0;
  let matches = 0;
  for (const h of expectedNorm) {
    if (actualSet.has(h)) matches += 1;
  }
  const unionSize = new Set([...expectedNorm, ...actualSet]).size;
  return unionSize > 0 ? matches / unionSize : 0;
}

export function matchSavedSheetToActual(
  actualSheetName: string,
  actualHeaders: string[],
  profileSheets: SavedSheetProfile[]
): { saved: SavedSheetProfile; score: number } | null {
  if (profileSheets.length === 0) return null;
  const normActualName = normalizeKey(actualSheetName);
  let best: { saved: SavedSheetProfile; score: number } | null = null;

  for (const saved of profileSheets) {
    const normSavedName = normalizeKey(saved.sheetNamePattern);
    const nameExact = normActualName === normSavedName && normActualName.length > 0;
    const namePartial =
      !nameExact &&
      normActualName.length > 2 &&
      normSavedName.length > 2 &&
      (normActualName.includes(normSavedName) || normSavedName.includes(normActualName));
    const overlap = headerOverlapScore(saved.expectedHeaders, actualHeaders);
    const score = overlap * 75 + (nameExact ? 25 : namePartial ? 14 : 0);

    if (!best || score > best.score) {
      best = { saved, score };
    }
  }

  return best && best.score >= 38 ? best : null;
}

export function evaluateProfileAgainstWorkbook(
  workbook: ParsedWorkbook,
  profile: ImportProfile
): ProfileMatchResult {
  const diffs: ProfileStructuralDiff[] = [];
  let totalScore = 0;
  let matchedSheets = 0;

  for (const sheet of workbook.sheets) {
    const match = matchSavedSheetToActual(sheet.sheetName, sheet.headers, profile.sheets);
    if (!match) continue;
    matchedSheets += 1;
    totalScore += match.score;

    const actualHeaderByNorm = new Map<string, string>();
    for (const h of sheet.headers) {
      actualHeaderByNorm.set(normalizeKey(h), h);
    }

    const expectedHeaderSet = new Set(match.saved.expectedHeaders.map(normalizeKey));
    const missingMappedHeaders: Array<{ fieldKey: string; expectedHeader: string }> = [];

    for (const [fieldKey, mappedHeader] of Object.entries(match.saved.columnMap)) {
      if (!mappedHeader) continue;
      if (match.saved.enabledFields[fieldKey] === false) continue;
      if (!actualHeaderByNorm.has(normalizeKey(mappedHeader))) {
        missingMappedHeaders.push({ fieldKey, expectedHeader: mappedHeader });
      }
    }

    const addedHeaders = sheet.headers.filter((h) => !expectedHeaderSet.has(normalizeKey(h)));

    if (missingMappedHeaders.length > 0 || addedHeaders.length > 0) {
      diffs.push({
        sheetName: sheet.sheetName,
        matchedProfileSheet: match.saved.sheetNamePattern,
        missingMappedHeaders,
        addedHeaders,
      });
    }
  }

  const coverage = workbook.sheets.length > 0 ? matchedSheets / workbook.sheets.length : 0;
  const avgScore = matchedSheets > 0 ? totalScore / matchedSheets : 0;
  const finalScore = Math.round(avgScore * (0.45 + 0.55 * coverage));

  return {
    profile,
    score: finalScore,
    diffs,
    hasStructuralChanges: diffs.some(
      (d) => d.missingMappedHeaders.length > 0 || d.addedHeaders.length > 0
    ),
  };
}

export function findBestMatchingProfile(
  workbook: ParsedWorkbook,
  profiles: ImportProfile[]
): ProfileMatchResult | null {
  if (profiles.length === 0 || workbook.sheets.length === 0) return null;
  let best: ProfileMatchResult | null = null;
  for (const profile of profiles) {
    const evaluated = evaluateProfileAgainstWorkbook(workbook, profile);
    if (evaluated.score >= 55 && (!best || evaluated.score > best.score)) {
      best = evaluated;
    }
  }
  return best;
}

export function applyProfileToConfigs(
  workbook: ParsedWorkbook,
  baseConfigs: Record<string, SheetImportConfig>,
  profile: ImportProfile
): {
  configs: Record<string, SheetImportConfig>;
  diffs: ProfileStructuralDiff[];
} {
  const nextConfigs: Record<string, SheetImportConfig> = { ...baseConfigs };
  const diffs: ProfileStructuralDiff[] = [];

  for (const sheet of workbook.sheets) {
    const base = baseConfigs[sheet.sheetName];
    if (!base) continue;

    const match = matchSavedSheetToActual(sheet.sheetName, sheet.headers, profile.sheets);
    if (!match) continue;

    const saved = match.saved;
    const actualByNorm = new Map<string, string>();
    for (const h of sheet.headers) {
      actualByNorm.set(normalizeKey(h), h);
    }

    const resolvedMap: Record<string, string> = {};
    const missingMappedHeaders: Array<{ fieldKey: string; expectedHeader: string }> = [];

    for (const [fieldKey, savedHeader] of Object.entries(saved.columnMap)) {
      if (!savedHeader) {
        resolvedMap[fieldKey] = '';
        continue;
      }
      const exactOrNorm = actualByNorm.get(normalizeKey(savedHeader));
      if (exactOrNorm) {
        resolvedMap[fieldKey] = exactOrNorm;
      } else {
        // Keep fallback from auto-detection if it found a replacement, otherwise leave unmapped & report diff
        resolvedMap[fieldKey] = base.columnMap[fieldKey] || '';
        if (saved.enabledFields[fieldKey] !== false) {
          missingMappedHeaders.push({ fieldKey, expectedHeader: savedHeader });
        }
      }
    }

    const expectedSet = new Set(saved.expectedHeaders.map(normalizeKey));
    const addedHeaders = sheet.headers.filter((h) => !expectedSet.has(normalizeKey(h)));

    if (missingMappedHeaders.length > 0 || addedHeaders.length > 0) {
      diffs.push({
        sheetName: sheet.sheetName,
        matchedProfileSheet: saved.sheetNamePattern,
        missingMappedHeaders,
        addedHeaders,
      });
    }

    nextConfigs[sheet.sheetName] = {
      ...base,
      enabled: saved.target !== 'ignore',
      target: saved.target,
      defaultCompanyStatus: saved.defaultCompanyStatus,
      columnMap: resolvedMap,
      enabledFields: { ...base.enabledFields, ...saved.enabledFields },
      matchRule: saved.matchRule,
      updatePreference: saved.updatePreference,
      statusEquivalences: { ...saved.statusEquivalences },
    };
  }

  return { configs: nextConfigs, diffs };
}
