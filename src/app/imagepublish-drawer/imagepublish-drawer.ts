import { Component, OnInit, inject, input, output, signal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { GatewayService } from '../gateway.service';
import { humanBytes } from '../image-publish';

interface RawPublish {
  status?: {
    phase?: string;
    conditions?: { type?: string; status?: string; reason?: string; message?: string }[];
    destination?: { location?: string; repository?: string; signingKeySecretName?: string };
    source?: {
      kind?: string;
      name?: string;
      volumeSnapshot?: string;
      pvcName?: string;
      sizeBytes?: number;
      osType?: string;
      copyFrom?: { repository?: string; digest?: string };
    };
    reference?: string;
    digest?: string;
    sizeBytes?: number;
    transferredBytes?: number;
    signed?: boolean;
    image?: string;
    startTime?: string;
    completionTime?: string;
  };
}

/**
 * describePublishSource says what a request reads: the source object, and how
 * (a snapshot through a VolumeSnapshot, a PVC read in place, or a registry copy).
 */
export function describePublishSource(s: NonNullable<RawPublish['status']>['source']): string {
  if (!s?.kind) return '—';
  const what = `${s.kind} ${s.name ?? ''}`;
  if (s.copyFrom?.repository)
    return `${what}, copied from ${s.copyFrom.repository}@${s.copyFrom.digest ?? ''}`;
  if (s.volumeSnapshot) return `${what}, read through VolumeSnapshot ${s.volumeSnapshot}`;
  if (s.pvcName) return `${what}, read from PVC ${s.pvcName}`;
  return what;
}

/**
 * ImagePublishDrawer is the detail drawer for a SwiftImagePublish: where it
 * reads from, where it pushes, how far it got and why it waits or failed.
 * Read-only: the request cannot change; delete it from the Explorer row (the
 * published image stays).
 */
@Component({
  selector: 'app-imagepublish-drawer',
  imports: [MatIconModule],
  templateUrl: './imagepublish-drawer.html',
  styleUrl: '../image-drawer/image-drawer.scss',
})
export class ImagePublishDrawer implements OnInit {
  private readonly gw = inject(GatewayService);
  readonly cluster = input.required<string>();
  readonly namespace = input.required<string>();
  readonly name = input.required<string>();
  readonly closed = output<void>();

  readonly phase = signal('');
  readonly reason = signal('');
  readonly message = signal('');
  readonly source = signal('');
  readonly location = signal('');
  readonly repository = signal('');
  readonly reference = signal('');
  readonly digest = signal('');
  readonly size = signal(0);
  readonly transferred = signal<string>('');
  readonly signed = signal(false);
  readonly image = signal('');
  readonly started = signal('');
  readonly completed = signal('');
  readonly error = signal<string | null>(null);

  readonly humanBytes = humanBytes;

  async ngOnInit(): Promise<void> {
    try {
      const r = await this.gw.resources.getResource({
        cluster: this.cluster(),
        kind: 'swiftimagepublishes',
        namespace: this.namespace(),
        name: this.name(),
      });
      const st = (JSON.parse(r.json) as RawPublish).status ?? {};
      const ready = (st.conditions ?? []).find((c) => c.type === 'Ready');
      this.phase.set(st.phase ?? 'Pending');
      this.reason.set(ready?.reason ?? '');
      this.message.set(ready?.message ?? '');
      this.source.set(describePublishSource(st.source));
      this.location.set(st.destination?.location ?? '');
      this.repository.set(st.destination?.repository ?? '');
      this.reference.set(st.reference ?? '');
      this.digest.set(st.digest ?? '');
      this.size.set(st.sizeBytes ?? st.source?.sizeBytes ?? 0);
      // A copy within one registry moves no data (blobs are mounted), so its
      // transferred count is absent, not unknown.
      if (st.transferredBytes) this.transferred.set(humanBytes(st.transferredBytes));
      else if (st.phase === 'Ready' && st.source?.copyFrom)
        this.transferred.set('0 B (blobs linked in the registry)');
      this.signed.set(!!st.signed);
      this.image.set(st.image ?? '');
      this.started.set(st.startTime ?? '');
      this.completed.set(st.completionTime ?? '');
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : String(e));
    }
  }
}
