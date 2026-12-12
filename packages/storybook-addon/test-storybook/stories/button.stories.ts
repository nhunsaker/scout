import { box, createStory } from "./helpers";

type ButtonArgs = { variant: string; size: string; type: string; isFullWidth: boolean; disabled: boolean };

const defaultArgs: ButtonArgs = { variant: "primary", size: "medium", type: "submit", isFullWidth: false, disabled: false };

export default {
  title: "Components/Button",
  component: "pie-button",
  argTypes: {
    variant: { control: "select", options: ["primary", "secondary", "outline", "ghost", "destructive", "inverse"] },
    size: { control: "select", options: ["xsmall", "small-expressive", "small-productive", "medium", "large"] },
    type: { control: "select", options: ["submit", "button", "reset"] },
  },
  args: defaultArgs,
};

const story = createStory<ButtonArgs>((a) => box("pie-button", a), defaultArgs);

export const Primary = story();
export const Secondary = story({ variant: "secondary" });
export const Ghost = story({ variant: "ghost" });
export const Large = story({ size: "large" });
