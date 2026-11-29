// Components available in every chapter/teaching MDX file without imports.
// Static diagrams: src/components/figures/*.astro (wrapped in ui/Figure.astro).
// To add a widget: create src/components/widgets/Foo.tsx, add a wrapper in
// src/components/embeds/Foo.astro (copy an existing one), and register it here.
import Answer from './ui/Answer.astro';
import Callout from './ui/Callout.astro';
import ListeningCue from './ui/ListeningCue.astro';
import Term from './ui/Term.astro';
import ChapterRef from './ui/ChapterRef.astro';
import DataTable from './ui/DataTable.astro';
import SignalChain from './figures/SignalChain.astro';
import GroupingGrid from './figures/GroupingGrid.astro';
import LeapRegression from './figures/LeapRegression.astro';
import ScalePattern from './figures/ScalePattern.astro';
import FormStrips from './figures/FormStrips.astro'; // v5-04
import EqualLoudness from './figures/EqualLoudness.astro'; // v1-03
import KeyboardRef from './embeds/KeyboardRef.astro';
import GrooveLab from './embeds/GrooveLab.astro';
import GrooveComplexity from './embeds/GrooveComplexity.astro';
import Metronome from './embeds/Metronome.astro';
import IntervalQuiz from './embeds/IntervalQuiz.astro';
import HarmonicBuilder from './embeds/HarmonicBuilder.astro';
import HarmonicLadder from './embeds/HarmonicLadder.astro';
import StringModes from './embeds/StringModes.astro';
import MicSpectrum from './embeds/MicSpectrum.astro';
import BeatingLab from './embeds/BeatingLab.astro';
import ChordRoughness from './embeds/ChordRoughness.astro';
import IntervalExplorer from './embeds/IntervalExplorer.astro';
import TuningComparator from './embeds/TuningComparator.astro';
import CadenceLab from './embeds/CadenceLab.astro';
import BuildLab from './embeds/BuildLab.astro';
import SongMap from './embeds/SongMap.astro';
import StreamingLab from './embeds/StreamingLab.astro';
import FusionLab from './embeds/FusionLab.astro';
import MelodyLab from './embeds/MelodyLab.astro';
import SynthLab from './embeds/SynthLab.astro';
import PerceptLab from './embeds/PerceptLab.astro'; // v1-03
// v3-01
import IntervalLab from './embeds/IntervalLab.astro';
import CentsLine from './figures/CentsLine.astro';
// v2-02
import MeterLab from './embeds/MeterLab.astro';
// v2-04
import PolyrhythmLab from './embeds/PolyrhythmLab.astro';
import PolyGrid from './figures/PolyGrid.astro';
import MetricalGrid from './figures/MetricalGrid.astro';
// v3-05
import VoicingLab from './embeds/VoicingLab.astro';
import MotionTypes from './figures/MotionTypes.astro';
// v7-01
import EchoLab from './embeds/EchoLab.astro';
// v1-01
import WaveLab from './embeds/WaveLab.astro';
import SpringTrace from './figures/SpringTrace.astro';
// v4-08
import MixLab from './embeds/MixLab.astro';
import CompressorCurve from './figures/CompressorCurve.astro';
// v3-06
import ProgressionLab from './embeds/ProgressionLab.astro';
import HarmonicMap from './figures/HarmonicMap.astro';
// v3-07
import JazzLab from './embeds/JazzLab.astro';
import PitchClock from './figures/PitchClock.astro';
// v6-04
import QuantizeLab from './embeds/QuantizeLab.astro';
import InventionToUse from './figures/InventionToUse.astro';

// v1-06
import ExpectationLab from './embeds/ExpectationLab.astro';
import ItpraTimeline from './figures/ItpraTimeline.astro';
// v2-03
import SyncopationLab from './embeds/SyncopationLab.astro';
import GroupingMeter from './figures/GroupingMeter.astro';
// v3-08
import CounterpointLab from './embeds/CounterpointLab.astro';
import TextureTypes from './figures/TextureTypes.astro';
// v2-01
import TempoLab from './embeds/TempoLab.astro';
import TimeScales from './figures/TimeScales.astro';
// v3-04
import ModeLab from './embeds/ModeLab.astro';
import ModeLadder from './figures/ModeLadder.astro';
import ScaleTuningLab from './embeds/ScaleTuningLab.astro'; // v3-02
import EdoErrors from './figures/EdoErrors.astro'; // v3-02
import PitchGrammarLab from './embeds/PitchGrammarLab.astro'; // v3-10
import OctaveMaps from './figures/OctaveMaps.astro'; // v3-10
// v5-05
import LoopLab from './embeds/LoopLab.astro';
import ArrangementView from './figures/ArrangementView.astro';
// v5-02
import DevelopmentLab from './embeds/DevelopmentLab.astro';
import VariationMap from './figures/VariationMap.astro';
// v4-01
import InstrumentLab from './embeds/InstrumentLab.astro';
import ExciterResonator from './figures/ExciterResonator.astro';
// v4-02
import VoiceLab from './embeds/VoiceLab.astro';
import SourceFilter from './figures/SourceFilter.astro';
// v3-09
import RowLab from './embeds/RowLab.astro';

// v5-01
import PhraseLab from './embeds/PhraseLab.astro';
import PhraseTypes from './figures/PhraseTypes.astro';

// v4-07
import RoomLab from './embeds/RoomLab.astro';
import PolarPatterns from './figures/PolarPatterns.astro';

// v4-06
import SampleLab from './embeds/SampleLab.astro';
import SamplingGrid from './figures/SamplingGrid.astro';

// v2-06
import TraditionLab from './embeds/TraditionLab.astro';
import KeyPatterns from './figures/KeyPatterns.astro';

// v4-03
import EnvelopeLab from './embeds/EnvelopeLab.astro';
import EnvelopeShapes from './figures/EnvelopeShapes.astro';

// v5-06
import LayerLab from './embeds/LayerLab.astro';
import TextureCurves from './figures/TextureCurves.astro';

// v2-07
import SyncLab from './embeds/SyncLab.astro';
import CouplingLab from './embeds/CouplingLab.astro';
import BodyMeter from './figures/BodyMeter.astro';

// v4-04
import OrchestraLab from './embeds/OrchestraLab.astro';
import OrchestraMap from './figures/OrchestraMap.astro';

// v6-03
import TransmissionLab from './embeds/TransmissionLab.astro';
import NotationStack from './figures/NotationStack.astro';

// v5-08
import ProsodyLab from './embeds/ProsodyLab.astro';

// v5-09
import EmotionCueLab from './embeds/EmotionCueLab.astro';

// v6-01
import SongFunctionQuiz from './embeds/SongFunctionQuiz.astro';

// v4-09
import SpectralLab from './embeds/SpectralLab.astro';
import TimbreSeqLab from './embeds/TimbreSeqLab.astro';

// v6-05
import RhythmPriorLab from './embeds/RhythmPriorLab.astro';
import TresilloRoutes from './figures/TresilloRoutes.astro';

// v6-02
import EnsembleLab from './embeds/EnsembleLab.astro';
import ExpressionLab from './embeds/ExpressionLab.astro';
import BeatPattern from './figures/BeatPattern.astro';

// v5-07
import ImprovLab from './embeds/ImprovLab.astro';
import ImprovMap from './figures/ImprovMap.astro';

export const mdxComponents = {
  Answer,
  Callout,
  ListeningCue,
  Term,
  ChapterRef,
  DataTable,
  SignalChain,
  GroupingGrid,
  LeapRegression,
  ScalePattern,
  FormStrips, // v5-04
  EqualLoudness, // v1-03
  KeyboardRef,
  GrooveLab,
  GrooveComplexity,
  Metronome,
  IntervalQuiz,
  HarmonicBuilder,
  HarmonicLadder,
  StringModes,
  MicSpectrum,
  BeatingLab,
  ChordRoughness,
  IntervalExplorer,
  TuningComparator,
  CadenceLab,
  BuildLab,
  SongMap,
  StreamingLab,
  FusionLab,
  MelodyLab,
  SynthLab,
  PerceptLab, // v1-03
  // v3-01
  IntervalLab,
  CentsLine,
  // v2-02
  MeterLab,
  // v2-04
  PolyrhythmLab,
  PolyGrid,
  MetricalGrid,
  // v3-05
  VoicingLab,
  MotionTypes,
  // v7-01
  EchoLab,
  WaveLab, // v1-01
  SpringTrace, // v1-01
  // v4-08
  MixLab,
  CompressorCurve,
  // v3-06
  ProgressionLab,
  HarmonicMap,
  // v3-07
  JazzLab,
  PitchClock,
  // v1-06
  ExpectationLab,
  ItpraTimeline,
  // v2-03
  SyncopationLab,
  GroupingMeter,
  // v3-04
  ModeLab,
  ModeLadder,
  ScaleTuningLab, // v3-02
  EdoErrors, // v3-02
  PitchGrammarLab, // v3-10
  OctaveMaps, // v3-10
  // v3-08
  CounterpointLab,
  TextureTypes,
  // v2-01
  TempoLab,
  TimeScales,
  // v5-02
  DevelopmentLab,
  VariationMap,
  // v4-01
  InstrumentLab,
  ExciterResonator,
  // v4-02
  VoiceLab,
  SourceFilter,
  // v5-05
  LoopLab,
  ArrangementView,
  // v6-04
  QuantizeLab,
  InventionToUse,
  // v3-09
  RowLab,

  // v5-01
  PhraseLab,
  PhraseTypes,

  // v4-07
  RoomLab,
  PolarPatterns,

  // v4-06
  SampleLab,
  SamplingGrid,

  // v2-06
  TraditionLab,
  KeyPatterns,

  // v4-03
  EnvelopeLab,
  EnvelopeShapes,

  // v5-06
  LayerLab,
  TextureCurves,

  // v2-07
  SyncLab,
  CouplingLab,
  BodyMeter,

  // v4-04
  OrchestraLab,
  OrchestraMap,

  // v6-03
  TransmissionLab,
  NotationStack,

  // v5-08
  ProsodyLab,

  // v5-09
  EmotionCueLab,

  // v6-01
  SongFunctionQuiz,

  // v4-09
  SpectralLab,
  TimbreSeqLab,

  // v6-05
  RhythmPriorLab,
  TresilloRoutes,

  // v6-02
  EnsembleLab,
  ExpressionLab,
  BeatPattern,

  // v5-07
  ImprovLab,
  ImprovMap,
};
