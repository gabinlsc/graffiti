import { Bloom, EffectComposer, Noise, Vignette } from '@react-three/postprocessing';

/** Post-traitement léger : halo des néons, vignette et grain (désactivable). */
export function Effects({ grain }: { grain: boolean }) {
  return (
    <EffectComposer multisampling={0}>
      <Bloom mipmapBlur intensity={0.7} luminanceThreshold={0.75} luminanceSmoothing={0.2} />
      <Vignette eskil={false} offset={0.25} darkness={0.7} />
      {grain ? <Noise opacity={0.05} premultiply /> : <></>}
    </EffectComposer>
  );
}
