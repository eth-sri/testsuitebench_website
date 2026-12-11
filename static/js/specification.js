const specificationMarkdown = markdownit({ html: false });

function renderSpecification(container, source) {
  container.classList.add('spec-document');
  container.innerHTML = specificationMarkdown.render(source);
}

function relevantSpecification(source, reference) {
  const references = new Set([...(reference || '').matchAll(/Spec\s+(\d+)\b/gi)].map(match => match[1]));
  const tokens = specificationMarkdown.parse(source, {});
  const lines = source.split('\n');
  const sections = [];
  for (let index = 0; index < tokens.length; index++) {
    const heading = tokens[index];
    if (heading.type !== 'heading_open') continue;
    const inline = tokens[index + 1];
    const title = inline.children?.map(token => token.content).join('') || inline.content;
    const number = title.match(/^Spec\s+(\d+)\b/i)?.[1];
    if (!references.has(number)) continue;
    let end = lines.length;
    for (let next = index + 1; next < tokens.length; next++) {
      if (tokens[next].type === 'heading_open' && Number(tokens[next].tag.slice(1)) <= Number(heading.tag.slice(1))) {
        end = tokens[next].map[0];
        break;
      }
    }
    sections.push(lines.slice(heading.map[0], end).join('\n').trim());
  }
  return sections.join('\n\n');
}
