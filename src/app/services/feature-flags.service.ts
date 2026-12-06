import { Injectable } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { FeatureFlag } from 'src/app/models/feature-flag';
import { FEATURES, UPLOAD_FEATURE } from 'src/app/config/feature-config';
import { RtdbService } from './rtdb.service';

export type FeatureFlagAuditField = 'enabled' | 'promotedRoute' | 'promotedRoutePending';

export interface FeatureFlagAuditRecord {
  flagId: string;
  field: FeatureFlagAuditField;
  from: boolean | string | null;
  to: boolean | string | null;
  actorUid: string;
  actorEmail: string;
  at: number;
}

@Injectable({
  providedIn: 'root'
})
export class FeatureFlagsService {
  private readonly FEATURES_PATH = 'features';
  private flagsLoaded = false;

  private flagsSubject: BehaviorSubject<Record<string, FeatureFlag | null>> = new BehaviorSubject<Record<string, FeatureFlag | null>>({});
  private flagsReadySubject = new BehaviorSubject<boolean>(false);

  constructor(private rtdb: RtdbService) {
    this.loadAllFlags();
  }

  loadAllFlags(): void {
    if (this.flagsLoaded) return;
    this.flagsLoaded = true;

    this.rtdb.object<Record<string, FeatureFlag>>(this.FEATURES_PATH).valueChanges().subscribe((flags) => {
      this.flagsSubject.next(flags || {});
      this.flagsReadySubject.next(true);
    }, (error) => {
      console.error('Error loading feature flags:', error);
      // Fail open: treat as all flags enabled so guards never dead-lock.
      this.flagsReadySubject.next(true);
    });
  }

  /** Emits true once the RTDB has delivered the initial flags snapshot (or the
   * load failed). Guards should combine with getAllFeatureFlags() and wait for
   * this before deciding, otherwise they read an empty map on first navigation. */
  flagsReady(): Observable<boolean> {
    return this.flagsReadySubject.asObservable();
  }

  getFeatureFlag(featureId: string): Observable<FeatureFlag | null> {
    return this.rtdb.object<FeatureFlag>(`${this.FEATURES_PATH}/${featureId}`).valueChanges();
  }

  setFeatureFlag(featureId: string, enabled: boolean): Promise<void> {
    return this.rtdb.object(`${this.FEATURES_PATH}/${featureId}`).set({
      enabled,
      updatedAt: Date.now(),
    }).catch(error => {
      console.error('Error setting feature flag:', error);
      throw error;
    });
  }

  getAllFeatureFlags(): Observable<Record<string, FeatureFlag | null>> {
    return this.flagsSubject.asObservable();
  }

  getEnabledFeatures(): string[] {
    const flags = this.flagsSubject.getValue();
    const toggleableFeatureIds = ['expressions', 'songs', 'music', 'videos', 'calendar', 'contacts', 'photos', 'chat', 'googleSignIn'];
    return toggleableFeatureIds.filter(id => {
      const flag = flags[id];
      return flag === null || flag === undefined || flag.enabled === true;
    });
  }

  /** Navigable destinations whose flag is on, mirroring the navbar filter.
   *  Deduped by route so view-toggle flags cannot repeat their feature. */
  getEnabledNavDestinations(): { label: string; route: string }[] {
    const flags = this.flagsSubject.getValue();
    const seen = new Set<string>();
    return [...FEATURES.filter(f => f.nav !== false), UPLOAD_FEATURE]
      .filter(f => {
        if (seen.has(f.route)) {
          return false;
        }
        seen.add(f.route);
        const flag = flags[f.id];
        if (flag === null || flag === undefined) {
          return f.defaultEnabled !== false;
        }
        return flag.enabled === true;
      })
      .map(f => ({ label: f.label, route: f.route }));
  }

  isEnabledNavRoute(route: string): boolean {
    return this.getEnabledNavDestinations().some(d => d.route === route);
  }

  getPromotedRoute(): Observable<string | null> {
    // DB stores { route, updatedAt } under `promotedRoute`; emit the route string.
    return this.rtdb.object<{ route?: string }>('promotedRoute').valueChanges().pipe(
      map(v => (v && typeof v === 'object' && v.route ? v.route : null)),
    );
  }

  setPromotedRoute(route: string): Promise<void> {
    return this.rtdb.object('promotedRoute').set({
      route,
      updatedAt: Date.now(),
    });
  }

  getPendingPromotedRoute(): Observable<string | null> {
    // Sibling node, same { route, updatedAt } shape as promotedRoute.
    return this.rtdb.object<{ route?: string }>('promotedRoutePending').valueChanges().pipe(
      map(v => (v && typeof v === 'object' && v.route ? v.route : null)),
    );
  }

  setPendingPromotedRoute(route: string): Promise<void> {
    return this.rtdb.object('promotedRoutePending').set({
      route,
      updatedAt: Date.now(),
    });
  }

  addFeatureFlagAudit(record: FeatureFlagAuditRecord): Promise<void> {
    const id = this.rtdb.createPushId();
    return this.rtdb.object(`featureFlagAudit/${id}`).set(record);
  }

  getFeatureFlagAudit(): Observable<FeatureFlagAuditRecord[]> {
    return this.rtdb.list<FeatureFlagAuditRecord>('featureFlagAudit').valueChanges();
  }
}
