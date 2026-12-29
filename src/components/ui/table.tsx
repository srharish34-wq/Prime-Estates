import * as React from 'react';
import { cn } from '@/components/ui/button';

/** Wraps the table in a card that scrolls sideways on small screens. */
const Table = React.forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement> & { containerClassName?: string }>(
  function Table({ className, containerClassName, ...props }, ref) {
    return (
      <div className={cn('card w-full overflow-x-auto', containerClassName)}>
        <table ref={ref} className={cn('w-full min-w-[640px] text-left text-sm', className)} {...props} />
      </div>
    );
  },
);

const TableHeader = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  function TableHeader({ className, ...props }, ref) {
    return <thead ref={ref} className={cn('bg-navy-900 text-xs uppercase tracking-wider text-white', className)} {...props} />;
  },
);

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  function TableBody({ className, ...props }, ref) {
    return <tbody ref={ref} className={cn('divide-y divide-navy-100', className)} {...props} />;
  },
);

const TableFooter = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  function TableFooter({ className, ...props }, ref) {
    return <tfoot ref={ref} className={cn('border-t border-navy-100 bg-mist font-semibold text-navy-900', className)} {...props} />;
  },
);

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(function TableRow(
  { className, ...props },
  ref,
) {
  return <tr ref={ref} className={cn('transition hover:bg-mist/70 data-[state=selected]:bg-gold-50', className)} {...props} />;
});

const TableHead = React.forwardRef<HTMLTableCellElement, React.ThHTMLAttributes<HTMLTableCellElement>>(function TableHead(
  { className, scope = 'col', ...props },
  ref,
) {
  return <th ref={ref} scope={scope} className={cn('px-4 py-3 font-semibold', className)} {...props} />;
});

const TableCell = React.forwardRef<HTMLTableCellElement, React.TdHTMLAttributes<HTMLTableCellElement>>(function TableCell(
  { className, ...props },
  ref,
) {
  return <td ref={ref} className={cn('px-4 py-3 align-middle text-slate-700', className)} {...props} />;
});

const TableCaption = React.forwardRef<HTMLTableCaptionElement, React.HTMLAttributes<HTMLTableCaptionElement>>(
  function TableCaption({ className, ...props }, ref) {
    return <caption ref={ref} className={cn('caption-bottom px-4 py-3 text-xs text-slate-500', className)} {...props} />;
  },
);

/** A friendly "nothing here" row. Set colSpan to the number of columns. */
function TableEmpty({ colSpan, children }: { colSpan: number; children: React.ReactNode }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell colSpan={colSpan} className="py-12 text-center text-slate-500">
        {children}
      </TableCell>
    </TableRow>
  );
}

export { Table, TableBody, TableCaption, TableCell, TableEmpty, TableFooter, TableHead, TableHeader, TableRow };