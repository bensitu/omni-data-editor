import {
  StrictMode,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createRoot } from 'react-dom/client';
import {
  columnFilteringFeature,
  createColumnHelper,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  filterFn_includesString,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_basic,
  sortFn_text,
  tableFeatures,
  useTable,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { dialog } from '@omnidataeditor/editor';
import { Button } from './ui/button.js';
import { Checkbox } from './ui/checkbox.js';
import shadcnLicense from './ui/LICENSE.md?url&no-inline';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from './ui/table.js';
import {
  createOrderEditor,
  orderFields,
  orderMessages,
  orderStatuses,
  OrderService,
  responseOptions,
  type Order,
  type SaveResponse,
} from '../shared/orders.js';
import { OrderTable, orderRowId } from './order-table.js';
import './style.css';
import '@omnidataeditor/theme-default/styles.css';

const features = tableFeatures({
  columnFilteringFeature,
  rowSelectionFeature,
  rowSortingFeature,
  rowPaginationFeature,
  filteredRowModel: createFilteredRowModel(),
  sortedRowModel: createSortedRowModel(),
  paginatedRowModel: createPaginatedRowModel(),
  filterFns: { includesString: filterFn_includesString },
  sortFns: { text: sortFn_text, basic: sortFn_basic },
});
const column = createColumnHelper<typeof features, Order>();
const columns = column.columns([
  column.accessor('id', { header: 'Order', sortFn: 'text' }),
  column.accessor('reference', {
    header: 'Reference',
    filterFn: 'includesString',
    sortFn: 'text',
  }),
  column.accessor('quantity', { header: 'Quantity', sortFn: 'basic' }),
  column.accessor('status', {
    header: 'Status',
    enableSorting: false,
    cell: ({ getValue }) =>
      orderStatuses.find((status) => status.value === getValue())?.label,
  }),
  column.accessor('revision', { header: 'Revision', enableSorting: false }),
]);

function Orders() {
  const response = useRef<HTMLSelectElement>(null);
  const [service] = useState(
    () =>
      new OrderService(() => {
        const select = response.current;
        if (!select) return 'success';
        const choice = select.value as SaveResponse;
        select.value = 'success';
        return choice;
      }),
  );
  const [store] = useState(() => new OrderTable(service.list()));
  const { orders, selection } = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
  );
  const [status, setStatus] = useState('Orders loaded.');
  const [reloadCount, setReloadCount] = useState(0);
  const editor = useRef<ReturnType<typeof createOrderEditor> | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    let mounted = true;
    const runtime = createOrderEditor(service, (message) => {
      if (mounted) setStatus(message);
    });
    runtime.attach(store.connect());
    runtime.use(
      dialog({
        fields: orderFields,
        title: 'Order details',
        messages: orderMessages,
      }),
    );
    editor.current = runtime;
    return () => {
      mounted = false;
      editor.current = null;
      void runtime.destroy();
    };
  }, [service, store, reloadCount]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const button = opener.current;
      if (
        button &&
        (!button.isConnected || button.disabled) &&
        document.activeElement === document.body
      ) {
        document.getElementById('add-order')?.focus();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [orders, selection]);
  const table = useTable({
    features,
    columns,
    data: orders,
    getRowId: orderRowId,
    initialState: { pagination: { pageIndex: 0, pageSize: 2 } },
    state: { rowSelection: selection },
    onRowSelectionChange: store.select,
    autoResetPageIndex: false,
  });
  const selected = orders.filter((order) => selection[orderRowId(order)]);
  const pageCount = Math.max(1, table.getPageCount());
  const pageIndex = table.state.pagination.pageIndex;
  useEffect(() => {
    if (pageIndex >= pageCount) table.setPageIndex(pageCount - 1);
  }, [pageIndex, pageCount, table]);
  const reference = table.getColumn('reference')!;
  const remember = (button: HTMLButtonElement) => {
    button.focus();
    opener.current = button;
  };
  const edit = (records: Order[], button: HTMLButtonElement) => {
    remember(button);
    if (records.length > 1) editor.current?.editMany(records);
    else if (records[0]) editor.current?.edit(records[0]);
  };
  const remove = async (button: HTMLButtonElement) => {
    const runtime = editor.current;
    if (!runtime || selected.length !== 1) return;
    remember(button);
    const result = await runtime.removeOrder(selected[0]!);
    if (editor.current !== runtime) return;
    if (result.status === 'removed')
      document.getElementById('add-order')?.focus();
  };
  const rows = table.getRowModel().rows;
  return (
    <main className="mx-auto max-w-5xl px-5 py-8 sm:px-10 sm:py-14">
      <nav aria-label="Examples" className="mb-7 text-sm text-primary">
        <a className="underline underline-offset-4" href="../">
          All examples
        </a>
      </nav>
      <header className="mb-7">
        <p className="mb-1 text-sm text-muted-foreground">
          TanStack Table · shadcn/ui
        </p>
        <h1 className="text-4xl font-semibold tracking-tight">Orders</h1>
        <p className="mt-2 text-muted-foreground">
          Edit an order or select records across pages to update them together.
        </p>
      </header>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button
          id="add-order"
          onClick={(event) => {
            remember(event.currentTarget);
            editor.current?.create();
          }}
        >
          Add order
        </Button>
        <Button
          variant="outline"
          disabled={!selected.length}
          onClick={(event) => edit(selected, event.currentTarget)}
        >
          Edit selected
        </Button>
        <Button
          variant="outline"
          disabled={selected.length !== 1}
          onClick={(event) => void remove(event.currentTarget)}
        >
          Remove selected
        </Button>
        <output
          className="px-2 text-sm text-muted-foreground"
          aria-live="polite"
        >
          {selected.length} selected
        </output>
      </div>
      <label className="mb-3 flex flex-wrap items-center gap-2 text-sm font-medium">
        Filter by reference
        <input
          type="search"
          value={String(reference.getFilterValue() ?? '')}
          onChange={(event) => {
            reference.setFilterValue(event.target.value);
            table.firstPage();
          }}
        />
      </label>
      <div className="rounded-md border">
        <Table aria-label="Orders">
          <TableHeader>
            {table.getHeaderGroups().map((group) => (
              <TableRow key={group.id}>
                <TableHead scope="col">
                  <Checkbox
                    aria-label="Select this page"
                    disabled={!rows.length}
                    checked={
                      table.getIsAllPageRowsSelected() ||
                      (table.getIsSomePageRowsSelected() && 'indeterminate')
                    }
                    onCheckedChange={(checked) =>
                      table.toggleAllPageRowsSelected(checked === true)
                    }
                  />
                </TableHead>
                {group.headers.map((header) => {
                  const sorted = header.column.getIsSorted();
                  const Icon =
                    sorted === 'asc'
                      ? ArrowUp
                      : sorted === 'desc'
                        ? ArrowDown
                        : ArrowUpDown;
                  return (
                    <TableHead
                      key={header.id}
                      scope="col"
                      aria-sort={
                        sorted
                          ? sorted === 'asc'
                            ? 'ascending'
                            : 'descending'
                          : undefined
                      }
                    >
                      {header.column.getCanSort() ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="-ml-2"
                          onClick={header.column.getToggleSortingHandler()}
                        >
                          <table.FlexRender header={header} />
                          <Icon aria-hidden="true" />
                        </Button>
                      ) : (
                        <table.FlexRender header={header} />
                      )}
                    </TableHead>
                  );
                })}
                <TableHead scope="col">Actions</TableHead>
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {rows.map((row) => (
              <TableRow
                key={row.id}
                data-state={row.getIsSelected() ? 'selected' : undefined}
              >
                <TableCell>
                  <Checkbox
                    aria-label={`Select ${row.original.id}`}
                    checked={row.getIsSelected()}
                    onCheckedChange={(checked) =>
                      row.toggleSelected(checked === true)
                    }
                  />
                </TableCell>
                {row.getAllCells().map((cell) => (
                  <TableCell key={cell.id}>
                    <table.FlexRender cell={cell} />
                  </TableCell>
                ))}
                <TableCell>
                  <Button
                    variant="ghost"
                    size="sm"
                    aria-label={`Edit ${row.original.id}`}
                    onClick={(event) =>
                      edit([row.original], event.currentTarget)
                    }
                  >
                    Edit
                  </Button>
                </TableCell>
              </TableRow>
            ))}
            {!rows.length && (
              <TableRow>
                <TableCell
                  colSpan={columns.length + 2}
                  className="py-8 text-center text-muted-foreground"
                >
                  No matching orders.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <nav
        className="mt-3 flex items-center justify-end gap-3 text-sm"
        aria-label="Order pages"
      >
        <span>
          Page {pageIndex + 1} of {pageCount}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={!table.getCanPreviousPage()}
          onClick={() => table.previousPage()}
        >
          Previous
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={!table.getCanNextPage()}
          onClick={() => table.nextPage()}
        >
          Next
        </Button>
      </nav>
      <section className="mt-8 border-t pt-5" aria-labelledby="service-title">
        <h2 className="text-lg font-semibold" id="service-title">
          Order service
        </h2>
        <div className="my-3 flex flex-wrap items-center gap-2 text-sm">
          <label htmlFor="response">Next save</label>
          <select ref={response} id="response">
            {responseOptions.map(({ value, label }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <Button
            variant="outline"
            onClick={() => {
              store.reload(service.list(), editor.current);
              if (editor.current?.hasUnconfirmedCreate())
                setReloadCount((count) => count + 1);
              setStatus('Orders reloaded from the order service.');
            }}
          >
            Reload orders
          </Button>
        </div>
        <p role="status" className="text-sm text-muted-foreground">
          {status}
        </p>
      </section>
      <footer className="mt-6 text-sm text-muted-foreground">
        <a href={shadcnLicense} className="underline underline-offset-4">
          shadcn/ui license
        </a>
      </footer>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Orders />
  </StrictMode>,
);
