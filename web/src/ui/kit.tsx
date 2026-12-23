import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Dialog } from '@base-ui/react/dialog';
import { clsx, type ClassValue } from 'clsx';
import { X } from 'lucide-react';
import type { ButtonHTMLAttributes, ReactElement, ReactNode } from 'react';
import { twMerge } from 'tailwind-merge';
import type { Side } from '../net/types';

export const cn = (...c: ClassValue[]) => twMerge(clsx(c));

const look = {
  utama: 'bg-api text-malam font-bold hover:bg-[#ffbf5c] active:bg-[#d8912a]',
  biasa: 'border border-tepi bg-papan text-tulang font-medium hover:bg-[#38231a] active:bg-kayu',
  polos: 'text-tulang font-medium hover:bg-papan active:bg-kayu',
  bahaya: 'border border-merah bg-kayu text-merah font-bold hover:bg-[#3a1712] active:bg-malam',
};
export const button = (kind: keyof typeof look = 'biasa', extra?: string) =>
  cn('inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-kulit px-4 text-base leading-tight transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-45', look[kind], extra);

export function Button({ kind, className, ...p }: { kind?: keyof typeof look } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" className={button(kind, className)} {...p} />;
}
export function IconButton({ label, className, children, ...p }: { label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" aria-label={label} title={label} className={button('polos', cn('size-11 shrink-0 px-0', className))} {...p}>
      {children}
    </button>
  );
}

export const Face = ({ puppet, className }: { puppet: number; className?: string }) => (
  <img src={`/art/face${puppet}.webp`} alt="" width={288} height={288} loading="lazy" className={cn('size-10 shrink-0 rounded-kulit bg-papan object-cover', className)} />
);

export const Card = ({ art, label, className }: { art: Side | 'back' | 'abdi' | 'bayang' | 'dalang'; label?: string; className?: string }) => (
  <img src={`/art/kartu-${art}.webp`} alt={label ?? ''} width={480} height={680} draggable={false} className={cn('h-auto w-24 rounded-[7%/5%] select-none', className)} />
);

const back = 'fixed inset-0 z-40 bg-malam/80 transition-opacity duration-150 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0';
const sheet =
  'fixed inset-x-0 bottom-0 z-50 max-h-[88dvh] overflow-y-auto overscroll-contain rounded-t-kulit border border-garis bg-kayu p-5 aman-bawah transition-[transform,opacity] duration-200 ease-out ' +
  'data-[ending-style]:translate-y-4 data-[ending-style]:opacity-0 data-[starting-style]:translate-y-4 data-[starting-style]:opacity-0 motion-reduce:transition-none ' +
  'sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:w-[min(92vw,34rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-kulit sm:data-[starting-style]:-translate-y-[47%] sm:data-[ending-style]:-translate-y-[47%]';

export function Modal({ title, trigger, children, open, onOpenChange, wide }: {
  title: string; trigger?: ReactElement; children: ReactNode; open?: boolean; onOpenChange?: (o: boolean) => void; wide?: boolean;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={(o) => onOpenChange?.(o)}>
      {trigger && <Dialog.Trigger render={trigger as never} />}
      <Dialog.Portal>
        <Dialog.Backdrop className={back} />
        <Dialog.Popup className={cn(sheet, wide && 'sm:w-[min(94vw,52rem)]')}>
          <div className="mb-3 flex items-start justify-between gap-3">
            <Dialog.Title className="pt-1.5 text-2xl leading-tight">{title}</Dialog.Title>
            <Dialog.Close render={<IconButton label="Tutup"><X aria-hidden className="size-5" /></IconButton>} />
          </div>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function Confirm({ title, text, action, onConfirm, trigger }: { title: string; text: string; action: string; onConfirm: () => void; trigger: ReactElement }) {
  return (
    <AlertDialog.Root>
      <AlertDialog.Trigger render={trigger as never} />
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className={back} />
        <AlertDialog.Popup className={sheet}>
          <AlertDialog.Title className="text-2xl leading-tight">{title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2 text-abu">{text}</AlertDialog.Description>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <AlertDialog.Close className={button('biasa')}>Batal</AlertDialog.Close>
            <AlertDialog.Close className={button('bahaya')} onClick={onConfirm}>{action}</AlertDialog.Close>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** A row of choices of which exactly one is active. */
export function Choice<T extends string>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: [T, ReactNode][]; onChange: (v: T) => void; disabled?: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="min-w-0">
      <legend className="mb-1.5 text-sm text-abu">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {options.map(([v, text]) => (
          <label key={v} className={cn(
            'relative flex min-h-11 cursor-pointer items-center rounded-kulit border px-3.5 leading-tight transition-colors duration-150 has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-api',
            v === value ? 'border-api bg-[#3b2611] font-bold text-tulang' : 'border-garis bg-papan text-abu hover:text-tulang', disabled && 'cursor-default')}>
            <input type="radio" className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-default" name={label} checked={v === value} onChange={() => onChange(v)} />
            {text}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const Problem = ({ children }: { children?: ReactNode }) => (
  <p role="alert" className={cn('text-merah', !children && 'sr-only')}>{children}</p>
);
