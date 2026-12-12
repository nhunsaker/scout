import { box, createStory } from "./helpers";

type TextInputArgs = { type: string; value: string; placeholder: string };

const defaultArgs: TextInputArgs = { type: "text", value: "", placeholder: "Postcode" };

export default { title: "Components/Text Input", component: "pie-text-input", args: defaultArgs };

const story = createStory<TextInputArgs>((a) => box("pie-text-input", a), defaultArgs);

export const Default = story();
export const Email = story({ type: "email" });
