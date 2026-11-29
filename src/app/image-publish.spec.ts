import { TestBed } from '@angular/core/testing';
import { GatewayService } from './gateway.service';
import { CreateImagePublish } from './create-imagepublish/create-imagepublish';
import { describePublishSource } from './imagepublish-drawer/imagepublish-drawer';
import {
  locationImageRepository,
  publishProblem,
  snapshotPublishable,
  PublishFields,
} from './image-publish';
import type { Location } from './storage-locations';

type Obj = Record<string, any>;

const loc = (kind: Location['kind'], repository: string): Location =>
  ({
    kind,
    name: 'l',
    namespace: kind === 'SwiftStorageLocation' ? 'team' : '',
    repository,
  }) as Location;

describe('image publish helpers', () => {
  it('only Ready csi and full-state oci snapshots are publishable', () => {
    expect(snapshotPublishable('csi-volume-snapshot', 'Ready', '')).toBe('');
    expect(snapshotPublishable('oci', 'Ready', 'reg/x@sha256:1')).toBe('');
    expect(snapshotPublishable('oci', 'Ready', '')).toContain('no disk artifact');
    expect(snapshotPublishable('s3', 'Ready', '')).toContain('cannot be published');
    expect(snapshotPublishable('local', 'Ready', '')).toContain('cannot be published');
    expect(snapshotPublishable('csi-volume-snapshot', 'Capturing', '')).toContain('not Ready');
  });

  // Mirrors the controller's imageRepository: a cluster location adds the namespace.
  it('places images like the controller', () => {
    expect(
      locationImageRepository(
        loc('SwiftClusterStorageLocation', 'reg.example/kube/'),
        'team',
        'noble',
      ),
    ).toBe('reg.example/kube/team/images/noble');
    expect(
      locationImageRepository(loc('SwiftStorageLocation', 'reg.example/team'), 'team', 'noble'),
    ).toBe('reg.example/team/images/noble');
  });

  const ok: PublishFields = {
    sourceName: 'snap',
    dest: 'location',
    image: 'noble',
    repository: '',
    tag: 'v1',
    insecure: false,
    verifyKey: '',
    createImage: false,
    createImageName: '',
  };

  it('accepts a complete request and names what is missing', () => {
    expect(publishProblem(ok)).toBe('');
    expect(publishProblem({ ...ok, sourceName: '' })).toContain('source');
    expect(publishProblem({ ...ok, image: '' })).toContain('image');
    expect(publishProblem({ ...ok, image: 'Noble' })).toContain('lower-case');
    expect(publishProblem({ ...ok, tag: '' })).toContain('tag');
    expect(publishProblem({ ...ok, tag: '-v1' })).toContain('tag');
    expect(publishProblem({ ...ok, createImage: true, createImageName: 'Bad_Name' })).toContain(
      'SwiftImage',
    );
  });

  it('checks an explicit repository', () => {
    const ex = { ...ok, dest: 'explicit' as const, image: '' };
    expect(publishProblem({ ...ex, repository: 'reg.example:5000/team/noble' })).toBe('');
    expect(publishProblem({ ...ex, repository: '' })).toContain('repository');
    expect(publishProblem({ ...ex, repository: 'https://reg.example/x' })).toContain('scheme');
    expect(publishProblem({ ...ex, repository: 'reg.example/x:v1' })).toContain('scheme');
    expect(
      publishProblem({ ...ex, repository: 'reg.example/x', insecure: true, verifyKey: 'k' }),
    ).toContain('TLS');
  });

  it('describes how a source is read', () => {
    expect(describePublishSource({ kind: 'SwiftGuest', name: 'g', pvcName: 'root' })).toBe(
      'SwiftGuest g, read from PVC root',
    );
    expect(
      describePublishSource({
        kind: 'SwiftSnapshot',
        name: 's',
        copyFrom: { repository: 'reg/a', digest: 'sha256:1' },
      }),
    ).toBe('SwiftSnapshot s, copied from reg/a@sha256:1');
    expect(describePublishSource(undefined)).toBe('—');
  });
});

describe('CreateImagePublish', () => {
  function form(): CreateImagePublish {
    TestBed.configureTestingModule({
      imports: [CreateImagePublish],
      providers: [{ provide: GatewayService, useValue: {} }],
    });
    return TestBed.createComponent(CreateImagePublish).componentInstance;
  }

  it('builds a location request with a created image', () => {
    const f = form();
    f.srcKind.set('guest');
    f.srcName.set('web');
    f.image.set('web-golden');
    f.tag.set('v1');
    f.locationKey.set('SwiftClusterStorageLocation/kube');
    f.toggleCreateImage(true);
    const spec = (f.build({}) as Obj)['spec'];
    expect(spec).toEqual({
      source: { guestRef: { name: 'web' } },
      destination: {
        tag: 'v1',
        image: 'web-golden',
        locationRef: { kind: 'SwiftClusterStorageLocation', name: 'kube' },
      },
      createImage: { name: 'web-golden' },
    });
  });

  // The CRD refuses connection fields beside a location; the form sends them
  // only with an explicit repository.
  it('sends connection fields only with an explicit repository', () => {
    const f = form();
    f.srcName.set('snap');
    f.tag.set('v1');
    f.image.set('x');
    f.credentials.set('creds');
    f.insecure.set(true);
    expect((f.build({}) as Obj)['spec']['destination']).toEqual({ tag: 'v1', image: 'x' });
    f.dest.set('explicit');
    f.repository.set('reg.example/team/x');
    f.signingKey.set('sign');
    f.overwriteTag.set(true);
    expect((f.build({}) as Obj)['spec']).toEqual({
      source: { snapshotRef: { name: 'snap' } },
      destination: {
        tag: 'v1',
        repository: 'reg.example/team/x',
        insecure: true,
        credentialsSecretRef: { name: 'creds' },
        signingKeySecretRef: { name: 'sign' },
        overwriteTag: true,
      },
    });
  });

  it('round-trips through YAML', () => {
    const f = form();
    const spec = {
      source: { imageRef: { name: 'noble' } },
      destination: { tag: 'v2', repository: 'reg.example/x', verifyKeySecretRef: { name: 'pub' } },
      osType: 'windows',
      storageClassName: 'fast',
    };
    f.hydrate({ spec });
    expect(f.srcKind()).toBe('image');
    expect(f.dest()).toBe('explicit');
    expect((f.build({}) as Obj)['spec']).toEqual(spec);
  });
});
