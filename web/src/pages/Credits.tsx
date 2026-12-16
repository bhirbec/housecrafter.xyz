import { MATERIALS, RECOMMENDED_CREDIT, textureUrl } from "@housecrafter/textures";
import { TEXTURE_BASE, categoryLabel } from "../house/materials";

/** Every texture the app ships, with its source, author and licence. */
export function Credits() {
  return (
    <section className="credits">
      <h1>Credits</h1>
      <p className="credit-line">{RECOMMENDED_CREDIT}</p>
      <p>
        The {MATERIALS.length} house materials below come from <a href="https://ambientcg.com">ambientCG</a> and are released under{" "}
        <a href="https://creativecommons.org/publicdomain/zero/1.0/">CC0 1.0</a>. Each asset's entry was read from ambientCG's catalogue on the
        date shown.
      </p>
      <table>
        <thead>
          <tr>
            <th aria-label="Preview" />
            <th>Material</th>
            <th>Category</th>
            <th>Source</th>
            <th>Author</th>
            <th>Licence</th>
            <th>Verified</th>
          </tr>
        </thead>
        <tbody>
          {MATERIALS.map((m) => (
            <tr key={m.id} data-material={m.id}>
              <td><img src={textureUrl(TEXTURE_BASE, m.maps.thumb)} alt="" width={48} height={48} loading="lazy" /></td>
              <td>{m.name}</td>
              <td>{categoryLabel(m.category)}</td>
              <td><a href={m.credit.url}>ambientCG {m.id}</a></td>
              <td>{m.credit.author}</td>
              <td><a href="https://creativecommons.org/publicdomain/zero/1.0/">{m.credit.license}</a></td>
              <td>{m.credit.verified}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
