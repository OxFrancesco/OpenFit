export async function shareTextFile(text: string, filename: string, kind: 'markdown' | 'json') {
  const type = kind === 'json' ? 'application/json' : 'text/markdown;charset=utf-8';
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
