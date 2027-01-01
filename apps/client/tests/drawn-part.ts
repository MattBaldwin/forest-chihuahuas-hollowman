import { ContainerType, PoiPartType } from '@fch/content';
import type { BufferGeometry } from 'three';
import { gameContent } from '../src/content';
import { buildPlaceholderGeometry } from '../src/scenes/flora/prop-geometry';
import { buildContainerGeometry } from '../src/scenes/gathering/container-geometry';

/** A part of a site as the game draws it: what can be searched has a model of its own. */
export function drawnPart(part: string): BufferGeometry {
  const content = gameContent();
  const container = content.all(ContainerType).find((d) => d.parts.some((p) => p === part));
  return container
    ? buildContainerGeometry(container.form, false)
    : buildPlaceholderGeometry(content.get(PoiPartType, part)!.placeholder);
}
