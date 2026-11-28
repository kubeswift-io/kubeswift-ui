import type { Location } from './storage-locations';

/**
 * SwiftImagePublish (kubeswift image.kubeswift.io, v0.29.0+): a one-shot
 * request that publishes a disk as a golden image. These helpers mirror the
 * controller and the CRD's admission rules so the form can say what a request
 * would do and why it would be refused; the controller still decides.
 */

export type PublishSourceKind = 'snapshot' | 'guest' | 'image';

/** The catalog key of each source kind, for pickers. */
export const SOURCE_KINDS: Record<PublishSourceKind, string> = {
  snapshot: 'swiftsnapshots',
  guest: 'swiftguests',
  image: 'swiftimages',
};

/** The spec.source field of each source kind. */
export const SOURCE_FIELDS: Record<PublishSourceKind, string> = {
  snapshot: 'snapshotRef',
  guest: 'guestRef',
  image: 'imageRef',
};

/** PublishSource is the source a drawer hands the Publish form. */
export interface PublishSource {
  kind: PublishSourceKind;
  name: string;
  namespace: string;
}

// A DNS-1123 subdomain, as the CRD requires of createImage.name.
const SUBDOMAIN = /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/;
// An OCI tag.
const TAG = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;
// One OCI repository path component.
const PATH_COMPONENT = /^[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*$/;

/**
 * snapshotPublishable says why a snapshot cannot be published, or '' when it
 * can: a Ready csi-volume-snapshot snapshot, or a Ready oci snapshot that
 * carries a disk artifact (full state).
 */
export function snapshotPublishable(backend: string, phase: string, ociDisk: string): string {
  if (backend !== 'csi-volume-snapshot' && backend !== 'oci')
    return `A ${backend || 'local'} snapshot cannot be published: only csi-volume-snapshot and full-state oci snapshots can.`;
  if (backend === 'oci' && !ociDisk)
    return 'This oci snapshot holds no disk artifact (it is not full state).';
  if (phase !== 'Ready') return 'The snapshot is not Ready yet.';
  return '';
}

/**
 * locationImageRepository is where a location puts an image: a cluster
 * location adds the namespace, so each namespace gets its own path.
 */
export function locationImageRepository(l: Location, namespace: string, image: string): string {
  const repo = l.repository.replace(/\/+$/, '');
  const img = image.trim() || '<image>';
  return l.kind === 'SwiftClusterStorageLocation'
    ? `${repo}/${namespace}/images/${img}`
    : `${repo}/images/${img}`;
}

/** PublishFields is what the form collects, for publishProblem. */
export interface PublishFields {
  sourceName: string;
  dest: 'location' | 'explicit';
  image: string;
  repository: string;
  tag: string;
  insecure: boolean;
  verifyKey: string;
  createImage: boolean;
  createImageName: string;
}

/** publishProblem is why the request would be refused at admission, or ''. */
export function publishProblem(f: PublishFields): string {
  if (!f.sourceName.trim()) return 'Pick a source.';
  if (f.dest === 'location') {
    const img = f.image.trim();
    if (!img) return 'Name the image: it becomes the last part of the repository path.';
    if (!img.split('/').every((c) => PATH_COMPONENT.test(c)))
      return 'An image name is lower-case letters, digits and . _ - separators (path parts split by /).';
  } else {
    const repo = f.repository.trim();
    if (!repo) return 'Name the repository to push to.';
    if (/[:@]/.test(repo.split('/').slice(1).join('/')) || /^[a-z]+:\/\//.test(repo))
      return 'The repository has no scheme, tag or digest: registry.example.com/team/images/name.';
    if (f.verifyKey.trim() && f.insecure)
      return 'Signature verification needs a TLS registry: cosign cannot verify over plaintext HTTP.';
  }
  if (!TAG.test(f.tag.trim()))
    return 'A tag is letters, digits and . _ - (up to 128, not starting with . or -).';
  if (f.createImage && !SUBDOMAIN.test(f.createImageName.trim()))
    return 'The SwiftImage name must be a lower-case DNS name.';
  return '';
}

/** humanBytes formats a byte count, '—' for zero. */
export function humanBytes(b: number): string {
  if (!b) return '—';
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB'];
  let i = 0;
  let v = b;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return v.toFixed(i ? 1 : 0) + ' ' + u[i];
}
