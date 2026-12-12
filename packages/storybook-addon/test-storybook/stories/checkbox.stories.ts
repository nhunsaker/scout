import { box, createStory } from "./helpers";

type CheckboxArgs = { checked: boolean; disabled: boolean; indeterminate: boolean };

const defaultArgs: CheckboxArgs = { checked: false, disabled: false, indeterminate: false };

export default { title: "Components/Checkbox", component: "pie-checkbox", args: defaultArgs };

const story = createStory<CheckboxArgs>((a) => box("pie-checkbox", a), defaultArgs);

export const Default = story();
export const Checked = story({ checked: true });
