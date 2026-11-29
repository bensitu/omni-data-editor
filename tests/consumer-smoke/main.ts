import { createEditor } from '@omnidataeditor/core';
import { bootstrapTableHost } from '@omnidataeditor/host-bootstrap-table';
import '@omnidataeditor/theme-default/styles.css';
document.body.textContent = [
  typeof createEditor,
  typeof bootstrapTableHost,
].join(', ');
