import { Component, OnInit, computed, input, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { FormShell } from '../form-shell/form-shell';
import { ResourceForm } from '../resource-form';
import { SecretField } from '../secret-field/secret-field';
import { SecretList, listNames, listNamesReport, listSecrets } from '../wizard-util';
import {
  Locations,
  loadLocations,
  ociLocations,
  resolveOCI,
  source as locSource,
} from '../storage-locations';
import {
  PublishSource,
  PublishSourceKind,
  SOURCE_FIELDS,
  SOURCE_KINDS,
  locationImageRepository,
  publishProblem,
} from '../image-publish';

type Obj = Record<string, unknown>;

/**
 * CreateImagePublish — a SwiftImagePublish: publish a snapshot, a stopped
 * guest's root disk or a SwiftImage to a registry as a golden image. The
 * request is one-shot (its spec cannot change), so this form only creates;
 * an existing request opens in the YAML editor.
 */
@Component({
  selector: 'app-create-imagepublish',
  imports: [MatIconModule, FormShell, SecretField],
  templateUrl: './create-imagepublish.html',
  styleUrl: '../wizard.scss',
})
export class CreateImagePublish extends ResourceForm implements OnInit {
  readonly kindKey = 'swiftimagepublishes';
  readonly apiVersion = 'image.kubeswift.io/v1alpha1';
  readonly kindName = 'SwiftImagePublish';
  readonly namespaced = true;

  /** A source chosen in a drawer (Publish on a snapshot or an image). */
  readonly initialSource = input<PublishSource | null>(null);

  readonly namespaces = signal<string[]>([]);
  readonly srcKind = signal<PublishSourceKind>('snapshot');
  readonly srcName = signal('');
  readonly srcNames = signal<string[]>([]);
  readonly srcListError = signal('');

  readonly dest = signal<'location' | 'explicit'>('location');
  readonly locations = signal<Locations>({ cluster: [], namespaced: [], error: '' });
  readonly locationKey = signal(''); // '' = the default; else "<kind>/<name>"
  readonly image = signal('');
  readonly repository = signal('');
  readonly tag = signal('');
  readonly overwriteTag = signal(false);
  readonly insecure = signal(false);
  readonly caBundle = signal('');
  readonly credentials = signal('');
  readonly signingKey = signal('');
  readonly verifyKey = signal('');
  readonly secrets = signal<SecretList | null>(null);

  readonly createImage = signal(false);
  readonly createImageName = signal('');
  readonly osType = signal('');
  readonly storageClass = signal('');

  /** Locations this namespace may name: its own, then the cluster's. */
  readonly offeredLocations = computed(() => ociLocations(this.locations(), this.namespace()));
  /** What the default would resolve to, as the controller would. */
  readonly defaultResolution = computed(() => resolveOCI(this.locations(), this.namespace()));
  readonly chosenLocation = computed(() => {
    const key = this.locationKey();
    if (!key) return this.defaultResolution().location;
    return this.offeredLocations().find((l) => locSource(l) === key) ?? null;
  });
  /** Where the image would be pushed, for the preview line. */
  readonly target = computed(() => {
    const tag = this.tag().trim() || '<tag>';
    if (this.dest() === 'explicit') return `${this.repository().trim() || '<repository>'}:${tag}`;
    const l = this.chosenLocation();
    return l ? `${locationImageRepository(l, this.namespace(), this.image())}:${tag}` : '';
  });
  readonly problem = computed(() =>
    publishProblem({
      sourceName: this.srcName(),
      dest: this.dest(),
      image: this.image(),
      repository: this.repository(),
      tag: this.tag(),
      insecure: this.insecure(),
      verifyKey: this.verifyKey(),
      createImage: this.createImage(),
      createImageName: this.createImageName(),
    }),
  );

  ngOnInit(): void {
    const s = this.initialSource();
    if (!s) return;
    this.srcKind.set(s.kind);
    this.srcName.set(s.name);
    if (!this.name()) this.name.set(`${s.name}-publish`.slice(0, 63).replace(/-+$/, ''));
    if (!this.image()) this.image.set(s.name);
  }

  protected override async onCluster(cluster: string): Promise<void> {
    this.namespaces.set(await listNames(this.gw, cluster, 'namespaces'));
    await this.onNamespace(cluster, this.namespace());
  }

  // Sources, Secrets and namespaced locations are all read in the request's
  // namespace: the controller never looks elsewhere.
  protected override async onNamespace(cluster: string, ns: string): Promise<void> {
    const [names, secrets, locs] = await Promise.all([
      listNamesReport(this.gw, cluster, SOURCE_KINDS[this.srcKind()], ns),
      listSecrets(this.gw, cluster, ns),
      loadLocations(this.gw, cluster, ns),
    ]);
    if (this.isStale(cluster, ns)) return;
    this.srcNames.set(names.names);
    this.srcListError.set(names.error);
    this.secrets.set(secrets);
    this.locations.set(locs);
  }

  async selectSrcKind(k: PublishSourceKind): Promise<void> {
    if (k === this.srcKind()) return;
    this.srcKind.set(k);
    this.srcName.set('');
    const cluster = this.cluster();
    const ns = this.namespace();
    const names = await listNamesReport(this.gw, cluster, SOURCE_KINDS[k], ns);
    if (this.isStale(cluster, ns) || k !== this.srcKind()) return;
    this.srcNames.set(names.names);
    this.srcListError.set(names.error);
  }

  toggleCreateImage(on: boolean): void {
    this.createImage.set(on);
    if (on && !this.createImageName().trim()) {
      const base =
        (this.dest() === 'location' ? this.image() : this.repository().split('/').pop()) ?? '';
      this.createImageName.set(base.trim().replace(/[^a-z0-9.-]/g, '-') || this.name().trim());
    }
  }

  hydrate(obj: Obj): void {
    const spec = (obj['spec'] ?? {}) as Obj;
    const src = (spec['source'] ?? {}) as Obj;
    for (const k of Object.keys(SOURCE_FIELDS) as PublishSourceKind[]) {
      const ref = src[SOURCE_FIELDS[k]] as Obj | undefined;
      if (ref) {
        this.srcKind.set(k);
        this.srcName.set(String(ref['name'] ?? ''));
      }
    }
    const d = (spec['destination'] ?? {}) as Obj;
    const name = (o: unknown) => String(((o ?? {}) as Obj)['name'] ?? '');
    if (d['repository']) {
      this.dest.set('explicit');
      this.repository.set(String(d['repository']));
    } else {
      this.dest.set('location');
      const ref = d['locationRef'] as Obj | undefined;
      this.locationKey.set(
        ref ? `${ref['kind'] || 'SwiftStorageLocation'}/${ref['name'] ?? ''}` : '',
      );
      this.image.set(String(d['image'] ?? ''));
    }
    this.tag.set(String(d['tag'] ?? ''));
    this.overwriteTag.set(!!d['overwriteTag']);
    this.insecure.set(!!d['insecure']);
    this.caBundle.set(String(d['caBundle'] ?? ''));
    this.credentials.set(name(d['credentialsSecretRef']));
    this.signingKey.set(name(d['signingKeySecretRef']));
    this.verifyKey.set(name(d['verifyKeySecretRef']));
    const ci = spec['createImage'] as Obj | undefined;
    this.createImage.set(!!ci);
    this.createImageName.set(ci ? String(ci['name'] ?? '') : '');
    this.osType.set(String(spec['osType'] ?? ''));
    this.storageClass.set(String(spec['storageClassName'] ?? ''));
  }

  build(base: Obj): Obj {
    const spec: Obj = {};
    spec['source'] = { [SOURCE_FIELDS[this.srcKind()]]: { name: this.srcName().trim() } };
    const d: Obj = { tag: this.tag().trim() };
    if (this.dest() === 'explicit') {
      d['repository'] = this.repository().trim();
      if (this.insecure()) d['insecure'] = true;
      if (this.caBundle().trim()) d['caBundle'] = this.caBundle();
      const ref = (v: string) => (v.trim() ? { name: v.trim() } : undefined);
      const refs: [string, string][] = [
        ['credentialsSecretRef', this.credentials()],
        ['signingKeySecretRef', this.signingKey()],
        ['verifyKeySecretRef', this.verifyKey()],
      ];
      for (const [k, v] of refs) if (ref(v)) d[k] = ref(v);
    } else {
      d['image'] = this.image().trim();
      const key = this.locationKey();
      if (key) {
        const [kind, ...rest] = key.split('/');
        d['locationRef'] = { kind, name: rest.join('/') };
      }
    }
    if (this.overwriteTag()) d['overwriteTag'] = true;
    spec['destination'] = d;
    if (this.osType()) spec['osType'] = this.osType();
    if (this.storageClass().trim()) spec['storageClassName'] = this.storageClass().trim();
    if (this.createImage()) spec['createImage'] = { name: this.createImageName().trim() };
    // The spec is the request: replace it whole (it cannot be edited anyway).
    base['spec'] = spec;
    return base;
  }

  canSave(): boolean {
    if (!this.cluster() || !this.namespace() || !this.name().trim()) return false;
    if (this.dest() === 'location' && !this.chosenLocation()) return false;
    return !this.problem();
  }
}
