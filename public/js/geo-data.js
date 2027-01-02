window.CENSUS_GEO_DATA = fetch('/data/gabon.json')
  .then(response => {
    if (!response.ok) throw new Error('Impossible de charger les données géographiques.');
    return response.json();
  });
