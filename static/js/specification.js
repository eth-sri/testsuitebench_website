const specificationMarkdown = markdownit({ html: false });

function renderSpecification(container, source) {
  container.classList.add('spec-document');
  container.innerHTML = specificationMarkdown.render(source);
}
