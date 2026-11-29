import type {
  EditorRuntime,
  EditorOptions,
  CommandOutcome,
  SessionSnapshot,
  SubmitOutcome,
  RemoveOutcome,
  StandardSchemaV1Like,
  BatchMutationOutcome,
} from '@omnidataeditor/editor';
import type { BootstrapTableOptions } from 'bootstrap-table';
import { bootstrapTableHost } from '@omnidataeditor/host-bootstrap-table';
type Employee = { id: number; name: string };
export function connectEmployees(
  table: JQuery<HTMLTableElement>,
  editor: EditorRuntime<Employee>,
  options: BootstrapTableOptions,
) {
  table.bootstrapTable({ ...options, uniqueId: 'id' });
  return editor.attach(
    bootstrapTableHost(table, {
      identity: (employee: Employee) => employee.id,
    }),
  );
}
export function consume(
  editor: EditorRuntime<Employee>,
  options: EditorOptions<Employee>,
  schema: StandardSchemaV1Like<Employee>,
  batch: BatchMutationOutcome<Employee>,
): void {
  const session = editor.create({ initial: { id: 1, name: 'Ada' } });
  const command: CommandOutcome = session.set('name', 'Grace');
  const snapshot: SessionSnapshot<Employee> = session.snapshot();
  const submit: Promise<SubmitOutcome<Employee>> = session.submit();
  const remove: Promise<RemoveOutcome> = editor.remove({ id: 1, name: 'Ada' });
  editor.editMany([{ id: 1, name: 'Ada' }]);
  editor.use({
    requiredCapabilities: [],
    mount(context) {
      context.dispatch({ type: 'reset' });
    },
    destroy() {},
  });
  editor.attach({ capabilities: {}, detach() {} });
  editor.on('mutation:uncertain', (record) => record.clientMutationId);
  void [options, schema, batch, command, snapshot, submit, remove];
}
