import type {
  AccountRecord,
  DashboardPayload,
  DeepListeningMetrics,
  FormatEfficiencySummary,
  Last24hSummary,
  MediaOriginType,
  PostFormat,
  PostRecord,
  RankedAccount,
  SemanticEdge,
  SemanticGraphData,
  SemanticNode,
  TermMatchSummary,
} from '../types/intel.ts';
import {
  getAlertEvents,
  getAlertRules,
  getAllAccounts,
  getAllPosts,
  getAllSearchTerms,
  getAllSnapshots,
  getAllTermMatches,
  getSetting,
  getStorageEngine,
  getSyncRuns,
  replaceTermMatchesAndStats,
  setSetting,
} from './db.ts';

function normalizeSpanishText(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function reindexAllPosts(): Promise<{
  terms_indexed: number;
  matches_found: number;
  indexed_at: string;
}> {
  const [posts, terms] = await Promise.all([getAllPosts(), getAllSearchTerms()]);
  const nowMs = Date.now();
  const recentCutoffMs = nowMs - 14 * 86400 * 1000;

  const matchesToPersist: Array<{ term_id: number; post_id: string; account_id: number; matched_text: string }> = [];
  const termStats: Array<{ id: number; mention_count: number; avg_er: number; trend_delta: number }> = [];

  for (const term of terms) {
    if (!term.is_active) {
      termStats.push({ id: term.id, mention_count: 0, avg_er: 0, trend_delta: 0 });
      continue;
    }

    const candidates = [term.term, ...term.aliases].filter((c) => c.trim().length > 0);
    const normalizedCandidates = candidates.map((c) => normalizeSpanishText(c.trim()));

    let mentionCount = 0;
    let erSum = 0;
    let recentCount = 0;
    let olderCount = 0;

    for (const post of posts) {
      const hay = normalizeSpanishText(`${post.caption} ${post.hashtags.join(' ')}`);
      let matchedOriginal: string | null = null;

      for (let i = 0; i < normalizedCandidates.length; i++) {
        const needle = normalizedCandidates[i];
        if (term.term_type === 'hashtag' || needle.startsWith('#')) {
          const rx = new RegExp(`(^|\\s)${escapeRegExp(needle)}(\\b|$)`, 'i');
          if (rx.test(hay)) {
            matchedOriginal = candidates[i];
            break;
          }
        } else if (term.term_type === 'exact_phrase' || needle.includes(' ')) {
          if (hay.includes(needle)) {
            matchedOriginal = candidates[i];
            break;
          }
        } else {
          const rx = new RegExp(`\\b${escapeRegExp(needle)}\\b`, 'i');
          if (rx.test(hay)) {
            matchedOriginal = candidates[i];
            break;
          }
        }
      }

      if (matchedOriginal) {
        mentionCount += 1;
        erSum += post.er_percent;
        const postTime = Date.parse(post.published_at) || nowMs;
        if (postTime >= recentCutoffMs) {
          recentCount += 1;
        } else {
          olderCount += 1;
        }
        matchesToPersist.push({
          term_id: term.id,
          post_id: post.post_id,
          account_id: post.account_id,
          matched_text: matchedOriginal,
        });
      }
    }

    const avgEr = mentionCount > 0 ? Number((erSum / mentionCount).toFixed(2)) : 0;
    const trendDelta =
      olderCount > 0
        ? Number((((recentCount - olderCount) / olderCount) * 100).toFixed(1))
        : recentCount > 0
          ? 100
          : 0;

    termStats.push({
      id: term.id,
      mention_count: mentionCount,
      avg_er: avgEr,
      trend_delta: trendDelta,
    });
  }

  await replaceTermMatchesAndStats(matchesToPersist, termStats);
  const indexedAt = new Date().toISOString();
  await setSetting('last_indexed_at', indexedAt);

  return {
    terms_indexed: terms.filter((t) => t.is_active).length,
    matches_found: matchesToPersist.length,
    indexed_at: indexedAt,
  };
}

function isIsoDate(val?: string): val is string {
  return typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim());
}

export async function buildDashboardPayload(range?: { from?: string; to?: string }): Promise<DashboardPayload> {
  const fromDate = isIsoDate(range?.from) ? range!.from!.trim() : null;
  const toDate = isIsoDate(range?.to) ? range!.to!.trim() : null;
  const isFiltered = Boolean(fromDate || toDate);

  const [
    accounts,
    allSnapshots,
    allPosts,
    terms,
    allMatches,
    syncRuns,
    lastIndexedAt,
    lastKarmaSyncAt,
    karmaIntervalStr,
    freeSyncEnabledStr,
    lastFreeSyncAt,
    alertRules,
    alertEvents,
  ] = await Promise.all([
    getAllAccounts(),
    getAllSnapshots(),
    getAllPosts(),
    getAllSearchTerms(),
    getAllTermMatches(),
    getSyncRuns(15),
    getSetting('last_indexed_at'),
    getSetting('last_karma_sync_at'),
    getSetting('karma_interval_minutes'),
    getSetting('free_sync_enabled'),
    getSetting('last_free_sync_at'),
    getAlertRules(),
    getAlertEvents(40),
  ]);

  // If term_matches is empty while active terms exist, perform initial indexing automatically
  if (allMatches.length === 0 && terms.some((t) => t.is_active) && allPosts.length > 0) {
    await reindexAllPosts();
    return buildDashboardPayload(range);
  }

  const allDates = [
    ...allPosts.map((p) => p.published_at.slice(0, 10)),
    ...allSnapshots.map((s) => s.snapshot_date.slice(0, 10)),
  ]
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
    .sort();
  const minDate = allDates[0] ?? null;
  const maxDate = allDates[allDates.length - 1] ?? null;

  const inRange = (isoDate: string): boolean => {
    if (!isFiltered) return true;
    const d = isoDate.slice(0, 10);
    if (fromDate && d < fromDate) return false;
    if (toDate && d > toDate) return false;
    return true;
  };

  const posts = isFiltered ? allPosts.filter((p) => inRange(p.published_at)) : allPosts;
  const filteredPostIds = isFiltered ? new Set(posts.map((p) => p.post_id)) : null;
  const matches = filteredPostIds ? allMatches.filter((m) => filteredPostIds.has(m.post_id)) : allMatches;
  const snapshots = isFiltered ? allSnapshots.filter((s) => inRange(s.snapshot_date)) : allSnapshots;

  const accountById = new Map<number, AccountRecord>();
  for (const a of accounts) accountById.set(a.id, a);

  const computeEstimatedReach = (
    followersVal: number,
    erVal: number,
    interactionsVal: number,
    activityCount: number
  ): number => {
    if (followersVal <= 0 || (activityCount <= 0 && interactionsVal <= 0 && erVal <= 0)) return 0;
    return Math.round(
      followersVal * Math.min(1.65, 0.14 * Math.max(1, activityCount) + erVal * 0.11) +
        interactionsVal * 3.2
    );
  };

  const formatShortDate = (isoDate: string): string => {
    const parts = isoDate.slice(0, 10).split('-');
    return parts.length === 3 ? `${parts[2]}/${parts[1]}` : isoDate;
  };

  const effFrom = fromDate || minDate || new Date().toISOString().slice(0, 10);
  const effTo = toDate || maxDate || new Date().toISOString().slice(0, 10);
  const rangeStartMs = Date.parse(`${effFrom}T00:00:00Z`);
  const rangeEndDayMs = Date.parse(`${effTo}T00:00:00Z`);
  const rangeSpanDays = Math.max(1, Math.round((rangeEndDayMs - rangeStartMs) / 86400000) + 1);

  const rankedUnsorted: Omit<RankedAccount, 'rank'>[] = accounts.map((acc) => {
    const allAccSnaps = allSnapshots
      .filter((s) => s.account_id === acc.id)
      .sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date) || a.week_index - b.week_index);
    const allAccPosts = allPosts.filter((p) => p.account_id === acc.id);
    const accSnaps = snapshots.filter((s) => s.account_id === acc.id);
    const accPosts = posts.filter((p) => p.account_id === acc.id);

    const earliestPostDate = allAccPosts.reduce((minD, p) => {
      const d = p.published_at.slice(0, 10);
      return d < minD ? d : minD;
    }, '9999-12-31');
    const usePostsOnly = allAccPosts.length > 0 && effTo >= earliestPostDate;
    const snapScaleFactor =
      isFiltered && allAccPosts.length === 0
        ? rangeSpanDays <= 2
          ? 1 / 7
          : rangeSpanDays < 7
            ? rangeSpanDays / 7
            : 1
        : 1;

    const resolveFollowersAt = (cutoffIso: string): number => {
      const match = [...allAccSnaps].reverse().find((s) => s.snapshot_date.slice(0, 10) <= cutoffIso);
      if (match && match.followers > 0) return match.followers;
      return allAccSnaps[0]?.followers || acc.followers;
    };

    const periodFollowers = isFiltered ? resolveFollowersAt(effTo) : acc.followers;

    let weekly_series: RankedAccount['weekly_series'];

    if (!isFiltered) {
      weekly_series = [1, 2, 3, 4].map((wk) => {
        const act = accSnaps.find((s) => s.cycle_label === 'actual' && s.week_index === wk);
        const prev = accSnaps.find((s) => s.cycle_label === 'anterior' && s.week_index === wk);
        const actInteractions = act ? act.likes + act.comments : 0;
        const prevInteractions = prev ? prev.likes + prev.comments : 0;
        const actFollowers = act?.followers || acc.followers;
        const prevFollowers = prev?.followers || actFollowers;
        return {
          week_label: `Sem ${wk}`,
          week_index: wk,
          actual_er: act ? act.er_percent : 0,
          anterior_er: prev ? prev.er_percent : 0,
          actual_ppi: act ? act.ppi_score : 0,
          anterior_ppi: prev ? prev.ppi_score : 0,
          actual_interactions: actInteractions,
          anterior_interactions: prevInteractions,
          actual_likes: act ? act.likes : 0,
          anterior_likes: prev ? prev.likes : 0,
          actual_reach: act
            ? computeEstimatedReach(actFollowers, act.er_percent, actInteractions, act.posts_count)
            : 0,
          anterior_reach: prev
            ? computeEstimatedReach(prevFollowers, prev.er_percent, prevInteractions, prev.posts_count)
            : 0,
          actual_followers: actFollowers,
          anterior_followers: prevFollowers,
        };
      });
    } else if (rangeSpanDays <= 2) {
      // 24h / sub-48h window: 4 circadian 6-hour slices anchored on in-range posts/snapshots + mirror prior day
      const sliceLabels = ['00–06h', '06–12h', '12–18h', '18–24h'];
      const circadianWeights = [0.14, 0.28, 0.34, 0.24];
      const priorEndIso = new Date(rangeStartMs - 86400000).toISOString().slice(0, 10);
      const priorStartIso = new Date(rangeStartMs - rangeSpanDays * 86400000).toISOString().slice(0, 10);
      const priorPosts = allAccPosts.filter((p) => {
        const d = p.published_at.slice(0, 10);
        return d >= priorStartIso && d <= priorEndIso;
      });
      const priorSnaps = allAccSnaps.filter((s) => {
        const d = s.snapshot_date.slice(0, 10);
        return d >= priorStartIso && d <= priorEndIso;
      });
      const usePriorPostsOnly = allAccPosts.length > 0 && priorEndIso >= earliestPostDate;

      const baseActEr =
        accPosts.length > 0
          ? accPosts.reduce((s, p) => s + p.er_percent, 0) / accPosts.length
          : usePostsOnly
            ? 0
            : accSnaps[accSnaps.length - 1]?.er_percent ?? 0;
      const baseActPpi =
        accPosts.length > 0
          ? Math.min(99, baseActEr * 18.2 + 12)
          : usePostsOnly
            ? 0
            : accSnaps[accSnaps.length - 1]?.ppi_score ?? 0;
      const baseActLikes =
        accPosts.length > 0
          ? accPosts.reduce((s, p) => s + p.likes, 0)
          : usePostsOnly
            ? 0
            : Math.round((accSnaps[accSnaps.length - 1]?.likes ?? 0) * snapScaleFactor);
      const baseActComments =
        accPosts.length > 0
          ? accPosts.reduce((s, p) => s + p.comments, 0)
          : usePostsOnly
            ? 0
            : Math.round((accSnaps[accSnaps.length - 1]?.comments ?? 0) * snapScaleFactor);

      const basePrevEr =
        priorPosts.length > 0
          ? priorPosts.reduce((s, p) => s + p.er_percent, 0) / priorPosts.length
          : usePriorPostsOnly
            ? 0
            : priorSnaps[priorSnaps.length - 1]?.er_percent ?? 0;
      const basePrevPpi =
        priorPosts.length > 0
          ? Math.min(99, basePrevEr * 18.2 + 12)
          : usePriorPostsOnly
            ? 0
            : priorSnaps[priorSnaps.length - 1]?.ppi_score ?? 0;
      const basePrevLikes =
        priorPosts.length > 0
          ? priorPosts.reduce((s, p) => s + p.likes, 0)
          : usePriorPostsOnly
            ? 0
            : Math.round((priorSnaps[priorSnaps.length - 1]?.likes ?? 0) / 7);
      const basePrevComments =
        priorPosts.length > 0
          ? priorPosts.reduce((s, p) => s + p.comments, 0)
          : usePriorPostsOnly
            ? 0
            : Math.round((priorSnaps[priorSnaps.length - 1]?.comments ?? 0) / 7);

      const priorFollowers = resolveFollowersAt(priorEndIso);

      weekly_series = sliceLabels.map((label, idx) => {
        const w = circadianWeights[idx];
        const shapeMult = 0.72 + w * 1.15;
        const actEr = baseActEr > 0 ? Number((baseActEr * shapeMult).toFixed(2)) : 0;
        const prevEr = basePrevEr > 0 ? Number((basePrevEr * shapeMult).toFixed(2)) : 0;
        const actPpi = baseActPpi > 0 ? Number(Math.min(99, baseActPpi * (0.9 + w * 0.4)).toFixed(1)) : 0;
        const prevPpi = basePrevPpi > 0 ? Number(Math.min(99, basePrevPpi * (0.9 + w * 0.4)).toFixed(1)) : 0;
        const actLikes = Math.round(baseActLikes * w);
        const prevLikes = Math.round(basePrevLikes * w);
        const actInt = Math.round((baseActLikes + baseActComments) * w);
        const prevInt = Math.round((basePrevLikes + basePrevComments) * w);
        return {
          week_label: label,
          week_index: idx + 1,
          actual_er: actEr,
          anterior_er: prevEr,
          actual_ppi: actPpi,
          anterior_ppi: prevPpi,
          actual_interactions: actInt,
          anterior_interactions: prevInt,
          actual_likes: actLikes,
          anterior_likes: prevLikes,
          actual_reach:
            actInt > 0 || actEr > 0
              ? computeEstimatedReach(periodFollowers, actEr, actInt, Math.max(1, accPosts.length))
              : 0,
          anterior_reach:
            prevInt > 0 || prevEr > 0
              ? computeEstimatedReach(priorFollowers, prevEr, prevInt, Math.max(1, priorPosts.length))
              : 0,
          actual_followers: periodFollowers,
          anterior_followers: priorFollowers,
        };
      });
    } else {
      // Multi-day filtered window: partition [effFrom, effTo] into 4 disjoint chronological sub-windows + mirror prior window
      const fullSpanMs = rangeSpanDays * 86400000;
      const bucketStarts = [0, 1, 2, 3].map((b) =>
        new Date(rangeStartMs + Math.round((b / 4) * rangeSpanDays) * 86400000).toISOString().slice(0, 10)
      );
      const bucketEnds = [0, 1, 2, 3].map((b) => {
        if (b === 3) return effTo;
        const startOff = Math.round((b / 4) * rangeSpanDays);
        const nextOff = Math.round(((b + 1) / 4) * rangeSpanDays);
        const endOff = Math.max(startOff, nextOff - 1);
        const candidate = new Date(rangeStartMs + endOff * 86400000).toISOString().slice(0, 10);
        return candidate > effTo ? effTo : candidate;
      });

      weekly_series = [0, 1, 2, 3].map((b) => {
        const bStart = bucketStarts[b];
        const bEnd = bucketEnds[b] < bStart ? bStart : bucketEnds[b];
        const pStart = new Date(Date.parse(`${bStart}T12:00:00Z`) - fullSpanMs).toISOString().slice(0, 10);
        const pEnd = new Date(Date.parse(`${bEnd}T12:00:00Z`) - fullSpanMs).toISOString().slice(0, 10);

        const bPosts = accPosts.filter((p) => {
          const d = p.published_at.slice(0, 10);
          return d >= bStart && d <= bEnd;
        });
        const bSnaps = accSnaps.filter((s) => {
          const d = s.snapshot_date.slice(0, 10);
          return d >= bStart && d <= bEnd;
        });

        const pPosts = allAccPosts.filter((p) => {
          const d = p.published_at.slice(0, 10);
          return d >= pStart && d <= pEnd;
        });
        const pSnaps = allAccSnaps.filter((s) => {
          const d = s.snapshot_date.slice(0, 10);
          return d >= pStart && d <= pEnd;
        });

        const useBucketPostsOnly = allAccPosts.length > 0 && bEnd >= earliestPostDate;
        const usePrevBucketPostsOnly = allAccPosts.length > 0 && pEnd >= earliestPostDate;
        const actFollowers = resolveFollowersAt(bEnd);
        const prevFollowers = resolveFollowersAt(pEnd);

        const actEr =
          bPosts.length > 0
            ? Number((bPosts.reduce((s, p) => s + p.er_percent, 0) / bPosts.length).toFixed(2))
            : !useBucketPostsOnly && bSnaps.length > 0
              ? Number((bSnaps.reduce((s, sn) => s + sn.er_percent, 0) / bSnaps.length).toFixed(2))
              : 0;
        const actPpi =
          !useBucketPostsOnly && bSnaps.length > 0
            ? Number((bSnaps.reduce((s, sn) => s + sn.ppi_score, 0) / bSnaps.length).toFixed(1))
            : actEr > 0
              ? Number(Math.min(99, actEr * 18.2 + 12).toFixed(1))
              : 0;
        const actLikes =
          bPosts.length > 0
            ? bPosts.reduce((s, p) => s + p.likes, 0)
            : useBucketPostsOnly
              ? 0
              : Math.round(bSnaps.reduce((s, sn) => s + sn.likes, 0) * snapScaleFactor);
        const actInt =
          bPosts.length > 0
            ? bPosts.reduce((s, p) => s + p.likes + p.comments, 0)
            : useBucketPostsOnly
              ? 0
              : Math.round(bSnaps.reduce((s, sn) => s + sn.likes + sn.comments, 0) * snapScaleFactor);

        const prevEr =
          pPosts.length > 0
            ? Number((pPosts.reduce((s, p) => s + p.er_percent, 0) / pPosts.length).toFixed(2))
            : !usePrevBucketPostsOnly && pSnaps.length > 0
              ? Number((pSnaps.reduce((s, sn) => s + sn.er_percent, 0) / pSnaps.length).toFixed(2))
              : 0;
        const prevPpi =
          !usePrevBucketPostsOnly && pSnaps.length > 0
            ? Number((pSnaps.reduce((s, sn) => s + sn.ppi_score, 0) / pSnaps.length).toFixed(1))
            : prevEr > 0
              ? Number(Math.min(99, prevEr * 18.2 + 12).toFixed(1))
              : 0;
        const prevLikes =
          pPosts.length > 0
            ? pPosts.reduce((s, p) => s + p.likes, 0)
            : usePrevBucketPostsOnly
              ? 0
              : Math.round(pSnaps.reduce((s, sn) => s + sn.likes, 0) * snapScaleFactor);
        const prevInt =
          pPosts.length > 0
            ? pPosts.reduce((s, p) => s + p.likes + p.comments, 0)
            : usePrevBucketPostsOnly
              ? 0
              : Math.round(pSnaps.reduce((s, sn) => s + sn.likes + sn.comments, 0) * snapScaleFactor);

        return {
          week_label: formatShortDate(bEnd),
          week_index: b + 1,
          actual_er: actEr,
          anterior_er: prevEr,
          actual_ppi: actPpi,
          anterior_ppi: prevPpi,
          actual_interactions: actInt,
          anterior_interactions: prevInt,
          actual_likes: actLikes,
          anterior_likes: prevLikes,
          actual_reach: computeEstimatedReach(
            actFollowers,
            actEr,
            actInt,
            bPosts.length || (useBucketPostsOnly ? 0 : bSnaps.length)
          ),
          anterior_reach: computeEstimatedReach(
            prevFollowers,
            prevEr,
            prevInt,
            pPosts.length || (usePrevBucketPostsOnly ? 0 : pSnaps.length)
          ),
          actual_followers: actFollowers,
          anterior_followers: prevFollowers,
        };
      });
    }

    const latestActSnap = [...accSnaps]
      .filter((s) => s.cycle_label === 'actual')
      .sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date) || a.week_index - b.week_index)
      .pop();
    const latestPrevSnap = [...accSnaps]
      .filter((s) => s.cycle_label === 'anterior')
      .sort((a, b) => a.snapshot_date.localeCompare(b.snapshot_date) || a.week_index - b.week_index)
      .pop();

    let latest_er = weekly_series[3].actual_er;
    let prev_er = weekly_series[3].anterior_er;
    let latest_ppi = weekly_series[3].actual_ppi;
    let prev_ppi = weekly_series[3].anterior_ppi;

    if (isFiltered) {
      const nonZeroEr = weekly_series.filter((w) => w.actual_er > 0);
      const nonZeroPrevEr = weekly_series.filter((w) => w.anterior_er > 0);
      if (accPosts.length > 0) {
        latest_er = Number((accPosts.reduce((s, p) => s + p.er_percent, 0) / accPosts.length).toFixed(2));
        latest_ppi =
          rangeSpanDays <= 2
            ? Number(Math.min(99, latest_er * 18.2 + 12).toFixed(1))
            : latestActSnap?.ppi_score ?? Number(Math.min(99, latest_er * 18.2 + 12).toFixed(1));
      } else if (usePostsOnly) {
        latest_er = 0;
        latest_ppi = 0;
      } else if (latestActSnap) {
        latest_er = latestActSnap.er_percent;
        latest_ppi = latestActSnap.ppi_score;
      } else if (nonZeroEr.length > 0) {
        latest_er = nonZeroEr[nonZeroEr.length - 1].actual_er;
        latest_ppi = nonZeroEr[nonZeroEr.length - 1].actual_ppi;
      } else if (latestPrevSnap) {
        latest_er = latestPrevSnap.er_percent;
        latest_ppi = latestPrevSnap.ppi_score;
      } else {
        latest_er = 0;
        latest_ppi = 0;
      }
      prev_er =
        usePostsOnly && nonZeroPrevEr.length > 0
          ? Number(
              (nonZeroPrevEr.reduce((s, w) => s + w.anterior_er, 0) / nonZeroPrevEr.length).toFixed(2)
            )
          : latestPrevSnap?.er_percent ??
            (nonZeroPrevEr.length > 0
              ? Number(
                  (nonZeroPrevEr.reduce((s, w) => s + w.anterior_er, 0) / nonZeroPrevEr.length).toFixed(2)
                )
              : 0);
      prev_ppi =
        usePostsOnly && nonZeroPrevEr.length > 0
          ? Number(
              (nonZeroPrevEr.reduce((s, w) => s + w.anterior_ppi, 0) / nonZeroPrevEr.length).toFixed(1)
            )
          : latestPrevSnap?.ppi_score ??
            (nonZeroPrevEr.length > 0
              ? Number(
                  (nonZeroPrevEr.reduce((s, w) => s + w.anterior_ppi, 0) / nonZeroPrevEr.length).toFixed(1)
                )
              : 0);
    }

    const er_delta_pts = Number((latest_er - prev_er).toFixed(2));
    const er_delta_pct = prev_er > 0 ? Number((((latest_er - prev_er) / prev_er) * 100).toFixed(1)) : 0;
    const ppi_delta_pts = Number((latest_ppi - prev_ppi).toFixed(1));

    const total_likes =
      usePostsOnly || accPosts.length > 0
        ? accPosts.reduce((sum, p) => sum + p.likes, 0)
        : Math.round(
            (isFiltered
              ? accSnaps.reduce((sum, s) => sum + s.likes, 0)
              : accSnaps.filter((s) => s.cycle_label === 'actual').reduce((sum, s) => sum + s.likes, 0)) *
              snapScaleFactor
          );
    const total_comments =
      usePostsOnly || accPosts.length > 0
        ? accPosts.reduce((sum, p) => sum + p.comments, 0)
        : Math.round(
            (isFiltered
              ? accSnaps.reduce((sum, s) => sum + s.comments, 0)
              : accSnaps.filter((s) => s.cycle_label === 'actual').reduce((sum, s) => sum + s.comments, 0)) *
              snapScaleFactor
          );
    const estimated_reach = computeEstimatedReach(
      periodFollowers,
      latest_er,
      total_likes + total_comments,
      usePostsOnly || accPosts.length > 0 ? accPosts.length : accSnaps.length
    );

    const formats: PostFormat[] = ['Reel', 'Video', 'Carrusel', 'Imagen'];
    const format_breakdown = formats.map((fmt) => {
      const fPosts = accPosts.filter((p) => p.format === fmt);
      const count = fPosts.length;
      const avg_er = count > 0 ? Number((fPosts.reduce((s, p) => s + p.er_percent, 0) / count).toFixed(2)) : 0;
      const avg_likes = count > 0 ? Math.round(fPosts.reduce((s, p) => s + p.likes, 0) / count) : 0;
      const avg_comments = count > 0 ? Math.round(fPosts.reduce((s, p) => s + p.comments, 0) / count) : 0;
      return { format: fmt, count, avg_er, avg_likes, avg_comments };
    });

    const sortedFormats = [...format_breakdown].sort((a, b) => b.avg_er - a.avg_er || b.count - a.count);
    let dominant_format: PostFormat;
    if (sortedFormats[0]?.count > 0) {
      dominant_format = sortedFormats[0].format;
    } else if (allAccPosts.length > 0) {
      const histFormats = formats
        .map((fmt) => {
          const fp = allAccPosts.filter((p) => p.format === fmt);
          const avgEr = fp.length > 0 ? fp.reduce((s, p) => s + p.er_percent, 0) / fp.length : 0;
          return { format: fmt, count: fp.length, avgEr };
        })
        .sort((a, b) => b.avgEr - a.avgEr || b.count - a.count);
      dominant_format = histFormats[0]?.count > 0 ? histFormats[0].format : 'Reel';
    } else {
      const net = acc.network.toLowerCase();
      dominant_format = net.includes('youtube') || net.includes('facebook')
        ? 'Video'
        : net.includes('x') || net.includes('twitter')
          ? 'Imagen'
          : 'Reel';
    }

    return {
      ...acc,
      followers: periodFollowers,
      latest_er,
      prev_er,
      er_delta_pts,
      er_delta_pct,
      latest_ppi,
      prev_ppi,
      ppi_delta_pts,
      total_posts: accPosts.length,
      total_likes,
      total_comments,
      estimated_reach,
      weekly_series,
      dominant_format,
      format_breakdown,
    };
  });

  rankedUnsorted.sort((a, b) => b.latest_ppi - a.latest_ppi || b.latest_er - a.latest_er);
  const rankedAccounts: RankedAccount[] = rankedUnsorted.map((item, index) => ({
    ...item,
    rank: index + 1,
  }));

  const count = rankedAccounts.length || 1;
  const avg_er = Number((rankedAccounts.reduce((s, a) => s + a.latest_er, 0) / count).toFixed(2));
  const avg_prev_er = Number((rankedAccounts.reduce((s, a) => s + a.prev_er, 0) / count).toFixed(2));
  const avg_ppi = Number((rankedAccounts.reduce((s, a) => s + a.latest_ppi, 0) / count).toFixed(1));
  const avg_prev_ppi = Number((rankedAccounts.reduce((s, a) => s + a.prev_ppi, 0) / count).toFixed(1));

  // Format efficiency summary
  const allFormats: PostFormat[] = ['Reel', 'Video', 'Carrusel', 'Imagen'];
  const totalPostCount = posts.length || 1;
  const format_efficiency: FormatEfficiencySummary[] = allFormats.map((fmt) => {
    const fPosts = posts.filter((p) => p.format === fmt);
    const fCount = fPosts.length;
    const avgFmtEr = fCount > 0 ? Number((fPosts.reduce((s, p) => s + p.er_percent, 0) / fCount).toFixed(2)) : 0;
    const avgLikes = fCount > 0 ? Math.round(fPosts.reduce((s, p) => s + p.likes, 0) / fCount) : 0;
    const avgComments = fCount > 0 ? Math.round(fPosts.reduce((s, p) => s + p.comments, 0) / fCount) : 0;
    const avgPpi = fCount > 0 ? Number(Math.min(99, avgFmtEr * 17.8 + (fmt === 'Reel' ? 6 : fmt === 'Carrusel' ? 3 : 0)).toFixed(1)) : 0;
    const top_post = [...fPosts].sort((a, b) => b.er_percent - a.er_percent)[0] ?? null;

    return {
      format: fmt,
      total_posts: fCount,
      share_percent: Number(((fCount / totalPostCount) * 100).toFixed(1)),
      avg_er: avgFmtEr,
      avg_ppi: avgPpi,
      avg_likes: avgLikes,
      avg_comments: avgComments,
      top_post,
    };
  });

  // Term match summaries
  const postById = new Map<string, PostRecord>();
  for (const p of posts) postById.set(p.post_id, p);

  const termSummaries: TermMatchSummary[] = terms.map((term) => {
    const tMatches = matches.filter((m) => m.term_id === term.id);
    const actorGroups = new Map<number, { mentions: number; erSum: number }>();

    for (const m of tMatches) {
      const post = postById.get(m.post_id);
      const curr = actorGroups.get(m.account_id) ?? { mentions: 0, erSum: 0 };
      curr.mentions += 1;
      curr.erSum += post ? post.er_percent : 0;
      actorGroups.set(m.account_id, curr);
    }

    const leading_actors = Array.from(actorGroups.entries())
      .map(([accId, stat]) => {
        const acc = accountById.get(accId);
        return {
          account_id: accId,
          handle: acc?.handle ?? '@cuenta',
          name: acc?.name ?? 'Cuenta Monitoreada',
          mentions: stat.mentions,
          avg_er: stat.mentions > 0 ? Number((stat.erSum / stat.mentions).toFixed(2)) : 0,
        };
      })
      .sort((a, b) => b.mentions - a.mentions || b.avg_er - a.avg_er)
      .slice(0, 5);

    const recent_posts = tMatches
      .map((m) => {
        const post = postById.get(m.post_id);
        if (!post) return null;
        return {
          post_id: post.post_id,
          handle: post.handle,
          published_at: post.published_at,
          format: post.format,
          caption: post.caption,
          er_percent: post.er_percent,
          matched_text: m.matched_text,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => b.published_at.localeCompare(a.published_at))
      .slice(0, 6);

    const matchedErSum = tMatches.reduce((sum, m) => sum + (postById.get(m.post_id)?.er_percent ?? 0), 0);
    const computedMentionCount = isFiltered ? tMatches.length : term.mention_count;
    const computedAvgEr = isFiltered
      ? tMatches.length > 0
        ? Number((matchedErSum / tMatches.length).toFixed(2))
        : 0
      : term.avg_er;

    return {
      term_id: term.id,
      term: term.term,
      cluster: term.cluster,
      term_type: term.term_type,
      aliases: term.aliases,
      is_active: term.is_active,
      mention_count: computedMentionCount,
      avg_er: computedAvgEr,
      trend_delta: term.trend_delta,
      leading_actors,
      recent_posts,
    };
  });

  // Semantic network graph (nodes from active terms + detected hashtags, edges by post co-occurrence)
  const activeTermSummaries = termSummaries.filter((t) => t.is_active && t.mention_count > 0);
  const nodeMap = new Map<string, SemanticNode>();
  const postEntities = new Map<string, Set<string>>();

  for (const ts of activeTermSummaries) {
    const id = `term:${ts.term}`;
    nodeMap.set(id, {
      id,
      label: ts.term,
      kind: ts.term.startsWith('#') ? 'hashtag' : 'term',
      cluster: ts.cluster,
      frequency: ts.mention_count,
      avg_er: ts.avg_er,
      trend_delta: ts.trend_delta,
    });
  }

  for (const m of matches) {
    const termObj = terms.find((t) => t.id === m.term_id && t.is_active);
    if (!termObj) continue;
    const nodeId = `term:${termObj.term}`;
    if (!postEntities.has(m.post_id)) postEntities.set(m.post_id, new Set());
    postEntities.get(m.post_id)!.add(nodeId);
  }

  // Also include hashtags from posts that aren't already explicit terms
  for (const p of posts) {
    if (!postEntities.has(p.post_id)) postEntities.set(p.post_id, new Set());
    for (const tag of p.hashtags) {
      const cleanTag = tag.startsWith('#') ? tag : `#${tag}`;
      const existingTermKey = `term:${cleanTag}`;
      if (nodeMap.has(existingTermKey)) {
        postEntities.get(p.post_id)!.add(existingTermKey);
      } else {
        const tagId = `tag:${cleanTag}`;
        const existing = nodeMap.get(tagId);
        if (existing) {
          existing.frequency += 1;
          existing.avg_er = Number(((existing.avg_er * (existing.frequency - 1) + p.er_percent) / existing.frequency).toFixed(2));
        } else {
          nodeMap.set(tagId, {
            id: tagId,
            label: cleanTag,
            kind: 'hashtag',
            cluster: 'Hashtags',
            frequency: 1,
            avg_er: p.er_percent,
            trend_delta: 0,
          });
        }
        postEntities.get(p.post_id)!.add(tagId);
      }
    }
  }

  const edgeWeights = new Map<string, number>();
  for (const entitySet of postEntities.values()) {
    const arr = Array.from(entitySet).sort();
    for (let i = 0; i < arr.length; i++) {
      for (let j = i + 1; j < arr.length; j++) {
        const key = `${arr[i]}||${arr[j]}`;
        edgeWeights.set(key, (edgeWeights.get(key) ?? 0) + 1);
      }
    }
  }

  const nodes = Array.from(nodeMap.values())
    .sort((a, b) => b.frequency - a.frequency)
    .slice(0, 22);
  const allowedIds = new Set(nodes.map((n) => n.id));
  const edges: SemanticEdge[] = Array.from(edgeWeights.entries())
    .map(([key, weight]) => {
      const [source, target] = key.split('||');
      return { source, target, weight };
    })
    .filter((e) => allowedIds.has(e.source) && allowedIds.has(e.target) && e.weight >= 1)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 48);

  const semantic_graph: SemanticGraphData = {
    nodes,
    edges,
    last_indexed_at: lastIndexedAt || new Date().toISOString(),
  };

  // Deep Listening metrics derived directly from DB records
  const totalInteractions = posts.reduce((sum, p) => sum + p.likes + p.comments, 0);
  const totalFollowers = rankedAccounts.reduce((sum, a) => sum + a.followers, 0);
  const positiveCount = posts.filter((p) => p.sentiment === 'Positivo').length;
  const polaridad_positiva_pct = posts.length > 0 ? Math.round((positiveCount / posts.length) * 100) : 0;

  const mediaChannels: MediaOriginType[] = ['Redes Sociales', 'Prensa Digital', 'Radio Regional', 'Televisión', 'Portales Web'];
  const media_origins = mediaChannels
    .map((channel) => {
      const cPosts = posts.filter((p) => p.source_media === channel);
      const cCount = cPosts.length;
      const cAvgEr = cCount > 0 ? Number((cPosts.reduce((s, p) => s + p.er_percent, 0) / cCount).toFixed(2)) : 0;
      return {
        channel,
        count: cCount,
        avg_er: cAvgEr,
        share_pct: Number(((cCount / Math.max(1, posts.length)) * 100).toFixed(1)),
      };
    })
    .sort((a, b) => b.count - a.count);

  const sortedByDateAsc = [...posts].sort((a, b) => a.published_at.localeCompare(b.published_at));
  const bucketLabels = ['0h–4h', '4h–8h', '8h–12h', '12h–16h', '16h–20h', '20h–24h'];
  const viral_curve = bucketLabels.map((slot, bIdx) => {
    const slice = sortedByDateAsc.filter((_, idx) => idx % bucketLabels.length === bIdx);
    const impact = slice.reduce((s, p) => s + Math.round((p.likes + p.comments) / 140), 0);
    const vel = slice.length > 0 ? Number((slice.reduce((s, p) => s + p.er_percent * 3.8, 0) / slice.length).toFixed(1)) : 0;
    return { slot, impact_score: Math.max(8, impact), velocity_score: Math.max(4, vel) };
  });

  const topActiveTerm = [...termSummaries].filter((t) => t.is_active).sort((a, b) => b.mention_count - a.mention_count)[0];
  const deep_listening: DeepListeningMetrics = {
    volumen_real: posts.length + matches.length,
    velocidad_viral_uh: Math.max(12, Math.round(totalInteractions / Math.max(1, posts.length * 14))),
    impacto_potencial: Math.round(totalFollowers * 0.042 + totalInteractions * 1.8),
    relevancia_est: Math.round(avg_ppi * 3.9 + matches.length * 1.5),
    polaridad_positiva_pct,
    tema_critico: topActiveTerm ? topActiveTerm.term.toUpperCase() : 'MONITOREO',
    media_origins,
    viral_curve,
  };

  const nowMs = Date.now();
  const cutoff24hMs = nowMs - 86400 * 1000;
  const cutoff48hMs = nowMs - 2 * 86400 * 1000;
  const todayIso = new Date(nowMs).toISOString().slice(0, 10);
  const cutoff24hIso = new Date(cutoff24hMs).toISOString().slice(0, 10);
  const cutoff48hIso = new Date(cutoff48hMs).toISOString().slice(0, 10);

  const in24hWindow = (publishedAt: string): boolean => {
    if (publishedAt.includes('T')) {
      const ts = Date.parse(publishedAt);
      if (Number.isFinite(ts)) return ts >= cutoff24hMs && ts <= nowMs + 60000;
    }
    const d = publishedAt.slice(0, 10);
    return d >= cutoff24hIso && d <= todayIso;
  };

  const inPrev24hWindow = (publishedAt: string): boolean => {
    if (publishedAt.includes('T')) {
      const ts = Date.parse(publishedAt);
      if (Number.isFinite(ts)) return ts >= cutoff48hMs && ts < cutoff24hMs;
    }
    const d = publishedAt.slice(0, 10);
    return d >= cutoff48hIso && d < cutoff24hIso;
  };

  const posts24h = allPosts.filter((p) => in24hWindow(p.published_at));
  const postsPrev24h = allPosts.filter((p) => inPrev24hWindow(p.published_at));

  const likes24h = posts24h.reduce((s, p) => s + p.likes, 0);
  const comments24h = posts24h.reduce((s, p) => s + p.comments, 0);
  const totalInteractions24h = likes24h + comments24h;
  const avgEr24h =
    posts24h.length > 0
      ? Number((posts24h.reduce((s, p) => s + p.er_percent, 0) / posts24h.length).toFixed(2))
      : 0;
  const activeAccounts24h = new Set(posts24h.map((p) => p.account_id)).size;
  const topPost24h =
    [...posts24h].sort((a, b) => b.likes + b.comments - (a.likes + a.comments))[0] ?? null;

  const prevInteractions24h = postsPrev24h.reduce((s, p) => s + p.likes + p.comments, 0);
  const prevAvgEr24h =
    postsPrev24h.length > 0
      ? Number((postsPrev24h.reduce((s, p) => s + p.er_percent, 0) / postsPrev24h.length).toFixed(2))
      : 0;

  const last_24h_summary: Last24hSummary = {
    window_start: cutoff24hIso,
    window_end: todayIso,
    posts_count: posts24h.length,
    total_interactions: totalInteractions24h,
    likes: likes24h,
    comments: comments24h,
    avg_er: avgEr24h,
    active_accounts_count: activeAccounts24h,
    top_post: topPost24h
      ? {
          handle: topPost24h.handle,
          format: topPost24h.format,
          er_percent: topPost24h.er_percent,
          interactions: topPost24h.likes + topPost24h.comments,
          published_at: topPost24h.published_at,
        }
      : null,
    prev_24h_posts_count: postsPrev24h.length,
    prev_24h_interactions: prevInteractions24h,
    prev_24h_avg_er: prevAvgEr24h,
  };

  return {
    storage_engine: getStorageEngine(),
    period: {
      from: fromDate,
      to: toDate,
      min_date: minDate,
      max_date: maxDate,
      is_filtered: isFiltered,
    },
    accounts: rankedAccounts,
    global_kpis: {
      total_accounts: rankedAccounts.length,
      total_posts: posts.length,
      avg_er,
      avg_ppi,
      total_mentions_indexed: matches.length,
      er_change_pts: Number((avg_er - avg_prev_er).toFixed(2)),
      ppi_change_pts: Number((avg_ppi - avg_prev_ppi).toFixed(1)),
      total_likes: rankedAccounts.reduce((s, a) => s + a.total_likes, 0),
      total_comments: rankedAccounts.reduce((s, a) => s + a.total_comments, 0),
      total_interactions: rankedAccounts.reduce((s, a) => s + a.total_likes + a.total_comments, 0),
      estimated_reach: rankedAccounts.reduce((s, a) => s + a.estimated_reach, 0),
      total_followers: rankedAccounts.reduce((s, a) => s + a.followers, 0),
    },
    last_24h_summary,
    deep_listening,
    format_efficiency,
    sync_status: {
      fanpage_karma_configured: Boolean(process.env.FANPAGE_KARMA_API_KEY?.trim()),
      webhook_configured: Boolean(process.env.INGEST_WEBHOOK_SECRET?.trim()),
      supabase_configured: getStorageEngine() === 'supabase',
      gemini_configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
      free_sync_enabled: freeSyncEnabledStr === 'true',
      last_free_sync_at: lastFreeSyncAt,
      karma_interval_minutes: Number(karmaIntervalStr || 60),
      last_karma_sync_at: lastKarmaSyncAt,
      recent_runs: syncRuns,
    },
    semantic_graph,
    terms: termSummaries,
    posts: posts.slice(0, 120),
    alert_rules: alertRules,
    alert_events: alertEvents,
  };
}
