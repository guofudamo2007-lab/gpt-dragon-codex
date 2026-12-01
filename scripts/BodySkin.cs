using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Media.Media3D;

// The authoring file bakes forward kinematics into rest-space affine matrices.
// Runtime interpolation, skin weights, projection and atlas registration match the web client.
public sealed class DragonBodySkin
{
    public sealed class Layer {
        public string name { get; set; }
        public int[] rect { get; set; }
        public int[] atlas { get; set; }
        public int cols { get; set; }
        public double[][] vertices { get; set; }
    }
    public sealed class Clip {
        public double period { get; set; }
        public double[][][] frames { get; set; }
    }
    public sealed class Bone {
        public string name { get; set; }
        public int parent { get; set; }
        public double[] pivot { get; set; }
    }
    public sealed class Rig {
        public Bone[] bones { get; set; }
        public int size { get; set; }
        public Layer[] layers { get; set; }
        public Dictionary<string,Clip> clips { get; set; }
    }
    private sealed class Part {
        public Layer Layer;
        public MeshGeometry3D Mesh;
        public GeometryModel3D Model;
        public Material Paint;
    }
    private readonly Rig rig;
    private readonly List<Part> parts = new List<Part>();
    private readonly Stopwatch timer = Stopwatch.StartNew();
    private readonly double[][] matrices, from;
    private readonly Matrix[] rendered, inherited;
    public readonly DragonCarry Carry = new DragonCarry();
    private string lastClip;
    private double changed, last, clock;
    public readonly MatrixTransform Head = new MatrixTransform();

    public Point Grip(int bone, double x, double y) {
        return rendered[bone].Transform(new Point(x,y));
    }

    public void BindHands(Viewport3D foreground, Viewport3D body) {
        foreground.Camera=body.Camera;
        var hands=new Model3DGroup();
        hands.Children.Add(new AmbientLight(Colors.White));
        foreach(var part in parts)
            if(part.Layer.name=="armL" || part.Layer.name=="armR") hands.Children.Add(part.Model);
        foreground.Children.Add(new ModelVisual3D { Content=hands });
    }

    public DragonBodySkin(Viewport3D view, string dataFile, BitmapSource atlas)
    {
        rig = new JavaScriptSerializer { MaxJsonLength = 8388608 }.Deserialize<Rig>(File.ReadAllText(dataFile));
        int bones = rig.clips["awake-idle"].frames[0].Length;
        rendered = new Matrix[bones];
        inherited = new Matrix[bones];
        matrices = new double[bones][];
        from = new double[bones][];
        for (int i=0; i<bones; i++) {
            matrices[i] = new double[] {1,0,0,1,0,0};
            from[i] = new double[6];
        }
        double half = rig.size/2.0;
        view.Camera = new OrthographicCamera(new Point3D(half,-half,2000), new Vector3D(0,0,-1), new Vector3D(0,1,0), rig.size);
        var group = new Model3DGroup();
        // White ambient lighting preserves the painted tones.
        group.Children.Add(new AmbientLight(Colors.White));
        foreach (var layer in rig.layers) {
            int[] a = layer.atlas, r = layer.rect;
            var crop = new CroppedBitmap(atlas,new Int32Rect(a[0],a[1],a[2],a[3]));
            crop.Freeze();
            var paint = new DiffuseMaterial(new ImageBrush(crop) { Stretch = Stretch.Fill });
            paint.Freeze();
            var mesh = new MeshGeometry3D();
            foreach (var v in layer.vertices) {
                mesh.TextureCoordinates.Add(new Point((v[0]-r[0])/r[2],(v[1]-r[1])/r[3]));
                mesh.Positions.Add(new Point3D(v[0],-v[1],parts.Count));
            }
            for (int i=0; i<layer.vertices.Length-layer.cols; i++) {
                if ((i+1)%layer.cols==0) continue;
                foreach(int n in new int[]{i,i+layer.cols,i+1, i+1,i+layer.cols,i+layer.cols+1})
                    mesh.TriangleIndices.Add(n);
            }
            mesh.TextureCoordinates.Freeze();
            mesh.TriangleIndices.Freeze();
            var model = new GeometryModel3D(mesh,paint);
            group.Children.Add(model);
            parts.Add(new Part { Layer=layer, Mesh=mesh, Model=model, Paint=paint });
        }
        view.Children.Add(new ModelVisual3D { Content=group });
    }

    public void Pose(string form, string activity, bool sleepy, double width)
    {
        string key=form+"-"+activity;
        Clip clip;
        if (!rig.clips.TryGetValue(key,out clip)) {
            key=form+"-idle";
            if (!rig.clips.TryGetValue(key,out clip)) clip=rig.clips["awake-idle"];
        }
        double now=timer.Elapsed.TotalSeconds;
        if (key!=lastClip) {
            for(int i=0;i<matrices.Length;i++) Array.Copy(matrices[i],from[i],6);
            changed=lastClip==null ? now-1 : now;
            lastClip=key;clock=0;
        }
        bool moving=SystemParameters.ClientAreaAnimation;
        if(moving) clock=(clock+Math.Min(.1,now-last)/clip.period)%1;
        last=now;
        double frame=clock*clip.frames.Length, f=frame-Math.Floor(frame);
        int idx=(int)frame;
        var a=clip.frames[idx];var b=clip.frames[(idx+1)%clip.frames.Length];
        double t=moving ? Math.Min(1,(now-changed)/.22) : 1;
        double smooth=t*t*(3-2*t);
        for(int i=0;i<matrices.Length;i++) for(int j=0;j<6;j++) {
            double dest=a[i][j]+(b[i][j]-a[i][j])*f;
            matrices[i][j]=from[i][j]+(dest-from[i][j])*smooth;
        }
        // Keep authored clip transitions independent of the pointer overlay.
        // Each joint inherits its parent's extra rotation about its posed pivot.
        double hold = Math.Max(0, Math.Min(1, Carry.Lift));
        bool overlay = Carry.Active || Carry.Dizzy;
        var rest = overlay ? rig.clips[form+"-idle"].frames[0] : null;
        for (int i=0; i<rendered.Length; i++) {
            var m = matrices[i];
            var pose = new Matrix(m[0],m[1],m[2],m[3],m[4],m[5]);
            if (overlay) {
                var r = rest[i];
                pose = new Matrix(m[0]+(r[0]-m[0])*hold, m[1]+(r[1]-m[1])*hold,
                    m[2]+(r[2]-m[2])*hold, m[3]+(r[3]-m[3])*hold,
                    m[4]+(r[4]-m[4])*hold, m[5]+(r[5]-m[5])*hold);
                var joint = rig.bones[i];
                var offset = joint.parent < 0 ? Carry.Root(form,rig.size) : inherited[joint.parent];
                if (joint.parent >= 0) {
                    var pivot = offset.Transform(pose.Transform(new Point(joint.pivot[0],joint.pivot[1])));
                    offset.RotateAt(Carry.JointAngle(joint.name,form),pivot.X,pivot.Y);
                }
                inherited[i] = offset;
                pose.Append(offset);
            }
            rendered[i] = pose;
        }
        for(int z=0;z<parts.Count;z++) {
            var part=parts[z];
            if(part.Layer.name=="sleepFace") {
                part.Model.Material=sleepy ? part.Paint : null;
                if(!sleepy) continue;
            }
            // Replace the collection once per frame. Individual live-point changes
            // would schedule a separate WPF invalidation for every vertex.
            var positions=new Point3DCollection(part.Layer.vertices.Length);
            foreach(var v in part.Layer.vertices) {
                var point = new Point(v[0],v[1]);
                var aPos = rendered[(int)v[2]].Transform(point);
                var bPos = rendered[(int)v[3]].Transform(point);
                double w = v[4];
                positions.Add(new Point3D(aPos.X+w*(bPos.X-aPos.X), -(aPos.Y+w*(bPos.Y-aPos.Y)), z));
            }
            positions.Freeze();part.Mesh.Positions=positions;
        }
        var h=rendered[2];
        h.OffsetX *= width/rig.size;
        h.OffsetY *= width/rig.size;
        Head.Matrix=h;
    }
}

// The window follows the hand exactly. Its skeleton carries the inertia.
public sealed class DragonCarry {
    struct Spring {
        public double position, speed;
        public void Step(double target,double dt,double rate,double damping) {
            speed += ((target-position)*rate*rate - 2*damping*rate*speed)*dt;
            position += speed*dt;
        }
        public bool Quiet { get { return Math.Abs(position)<.002 && Math.Abs(speed)<.025; } }
    }
    // Confirm a change of direction only after travelling one fifth of a
    // character width back from a peak. Tiny hand tremors never count.
    struct ShakeAxis {
        double peak, peakTime, lastTurn;
        int direction, turns;
        public bool Sample(double position,double now) {
            double distance=position-peak;
            if (direction==0) {
                if (Math.Abs(distance)>=.20) {
                    direction=Math.Sign(distance); peak=position; peakTime=now;
                }
                return false;
            }
            if (distance*direction>0) { peak=position; peakTime=now; return false; }
            if (distance*direction>-.20) return false;
            double duration=Math.Max(.001,now-peakTime);
            bool brisk=duration<=.32 && Math.Abs(distance)/duration>=1.1;
            turns=brisk ? (turns>0 && now-lastTurn<=.62 ? turns+1 : 1) : 0;
            direction=-direction; peak=position; peakTime=lastTurn=now;
            return turns>=3;
        }
    }
    ShakeAxis horizontal, vertical;
    double dizzyLeft, dizzyAge;
    bool animated;
    const double Recovery=2.4;
    public bool Dizzy { get { return dizzyLeft>0; } }
    public double DizzyStrength { get { return Math.Min(1,Math.Min(dizzyAge/.10,dizzyLeft/.55)); } }
    public double DizzyPhase { get { return animated ? dizzyAge*4.1 : 0; } }
    Spring lift, swing, rise, tail;
    Point pin;
    double lastX, lastY, travelX, travelY, beat;
    public bool Held { get; private set; }
    public bool Active { get; private set; }
    public double Lift { get { return lift.position; } }

    public void Begin(double pinX,double pinY) {
        pin = new Point(Math.Max(0,Math.Min(1,pinX)),Math.Max(0,Math.Min(1,pinY)));
        horizontal=vertical=new ShakeAxis();
        lastX=lastY=travelX=travelY=beat=0;
        Held=Active=true;
    }
    // Distances are measured in sprite widths, independent of size and monitor DPI.
    public void Track(double x,double y,double seconds) {
        if (!Held) return;
        bool shakeX=horizontal.Sample(x,seconds), shakeY=vertical.Sample(y,seconds);
        if (shakeX || shakeY) {
            if (!Dizzy) dizzyAge=0;
            dizzyLeft=Recovery;
        }
        travelX += x-lastX; travelY += y-lastY;
        lastX=x; lastY=y;
    }
    public void Release() {
        if (!Held) return;
        Held=false;
        // A flick can cross the threshold and release between two render ticks.
        if (lift.position < .12) { lift.position=.12; lift.speed=1.8; }
        else lift.speed=Math.Min(lift.speed,-4*lift.position);
    }
    public void Step(double seconds,bool animate) {
        if (seconds<=0) return;
        animated=animate;
        if (Dizzy) {
            dizzyLeft=Math.Max(0,dizzyLeft-seconds);
            dizzyAge+=seconds;
        }
        if (!Active) return;
        if (!animate) {
            lift = new Spring {position=Held ? 1 : 0};
            tail=swing=rise=new Spring(); travelX=travelY=0; Active=Held;
            return;
        }
        double dt=Math.Min(.14,seconds);
        double vx=Math.Tanh(travelX/(dt*1.7));
        double vy=Math.Tanh(travelY/(dt*1.7));
        travelX=travelY=0;
        if (Held) beat+=dt;
        // Small fixed-size substeps keep a slow dispatcher tick stable.
        int count=(int)Math.Ceiling(dt*120);
        for(int i=0;i<count;i++) {
            double h=dt/count;
            lift.Step(Held ? 1 : 0,h,18,Held ? .76 : .48);
            swing.Step(vx,h,19,.63);
            rise.Step(vy,h,16,.70);
            tail.Step(swing.position,h,12,.48);
        }
        if (!Held && lift.Quiet && swing.Quiet && tail.Quiet && rise.Quiet) {
            lift=swing=rise=tail=new Spring(); Active=false;
        }
    }
    public Matrix Root(string form,int size) {
        double x=pin.X*size, y=pin.Y*size;
        double sway = form=="sleepy" ? 18 : form=="awakened" ? 12 : 15;
        var m=Matrix.Identity;
        double stretch=.05*lift.position-.046*rise.position;
        m.ScaleAt(1-stretch*.58,1+stretch,x,y);
        m.RotateAt(sway*swing.position,x,y);
        if (Dizzy && animated) m.RotateAt(Math.Sin(DizzyPhase*1.7)*4*DizzyStrength,size*.5,size*.82);
        return m;
    }
    public double JointAngle(string name,string form) {
        double l=lift.position, s=swing.position, v=rise.position;
        double wing = (form=="awakened" ? 23 : 16)*l;
        double flutter = Math.Sin(beat*(form=="sleepy" ? 5 : 9))*l*3;
        switch(name) {
            case "spine": return -3*l+3*s;
            case "head": return 5*l-9*s+3*v+DizzyStrength*(3+4*Math.Sin(DizzyPhase*1.7-.5));
            case "shoulderL": return -26*l+8*s+5*v;
            case "shoulderR": return 26*l+8*s-5*v;
            case "elbowL": return -40*l+6*s;
            case "elbowR": return 40*l+6*s;
            case "wristL": return 10*l-5*s;
            case "wristR": return -10*l-5*s;
            case "wingL": return wing+flutter+7*s-7*v;
            case "wingR": return -wing-flutter+7*s+7*v;
            case "tailRoot": return 9*l+9*s+8*v;
            case "tailTip": return 8*l+18*tail.position+6*v;
            default: return 0;
        }
    }
}

// Drawn in the master artwork's coordinates; the viewbox shares the head
// transform with the painted expressions, even on a moving or resized pet.
public sealed class DragonDizzyFace : FrameworkElement {
    readonly Geometry spiral, star;
    readonly Pen eyelidInk, glint, starEdge;
    readonly Brush iris, gold, lilac;
    double strength, phase;
    public DragonDizzyFace() {
        Width=Height=1254; IsHitTestVisible=false;
        iris=new SolidColorBrush(Color.FromRgb(220,204,250));
        gold=new SolidColorBrush(Color.FromRgb(255,220,130));
        lilac=new SolidColorBrush(Color.FromRgb(222,193,255));
        eyelidInk=new Pen(new SolidColorBrush(Color.FromRgb(91,61,132)),5.0);
        glint=new Pen(Brushes.White,7.5);
        starEdge=new Pen(new SolidColorBrush(Color.FromRgb(112,79,142)),3.3);
        foreach(var pen in new[]{eyelidInk,glint,starEdge}) {
            pen.StartLineCap=pen.EndLineCap=PenLineCap.Round; pen.LineJoin=PenLineJoin.Round; pen.Freeze();
        }
        var line=new StreamGeometry();
        using (var g=line.Open()) {
            g.BeginFigure(new Point(0,0),false,false);
            for(int i=1;i<=80;i++) {
                double t=i/80.0, a=t*Math.PI*3.25;
                g.LineTo(new Point(t*24*Math.Cos(a),t*24*Math.Sin(a)),true,true);
            }
        }
        spiral=line; spiral.Freeze();
        star=Geometry.Parse("M 0,-22 Q 3,-6 9,-5 L 19,-4 Q 7,1 6,6 L 2,21 Q -2,8 -7,5 L -19,2 Q -6,-2 -5,-7 Z"); star.Freeze();
    }
    public void Update(double amount,double angle) {
        if (strength==amount && (amount==0 || phase==angle)) return;
        strength=amount; phase=angle; InvalidateVisual();
    }
    protected override void OnRender(DrawingContext dc) {
        if (strength<=0) return;
        dc.PushOpacity(strength);
        for(int i=0;i<2;i++) {
            dc.PushTransform(new TranslateTransform(i==0 ? 533 : 710,505));
            dc.DrawEllipse(iris,null,new Point(0,0),26,25);
            dc.PushTransform(new RotateTransform((i==0 ? 1 : -1)*phase*50));
            dc.DrawGeometry(null,glint,spiral);
            dc.DrawGeometry(null,eyelidInk,spiral);
            dc.Pop(); dc.Pop();
        }
        for(int i=0;i<3;i++) {
            double a=phase+i*2*Math.PI/3, depth=(Math.Sin(a)+1)*.5;
            dc.PushTransform(new TranslateTransform(624+201*Math.Cos(a),121+42*Math.Sin(a)));
            dc.PushTransform(new ScaleTransform(1.08+.55*depth,1.08+.55*depth));
            dc.PushTransform(new RotateTransform(18*Math.Cos(a)));
            dc.DrawGeometry(i==1 ? lilac : gold,starEdge,star);
            dc.Pop(); dc.Pop(); dc.Pop();
        }
        dc.Pop();
    }
}

// Draw the page and pencil at the rig's actual wrist positions. The face and
// its effort-dependent irises remain separate from these work gestures.
public sealed class DragonWorkProps : FrameworkElement {
    readonly DragonBodySkin skin;
    readonly Stopwatch clock=Stopwatch.StartNew();
    readonly Brush cover, paper, shadow, gold, ink;
    readonly Pen edge, rule;
    string shown="";
    double since, lowerAt=-1, amount, phase;
    const double Beat=1.45, Travel=.26;
    public DragonWorkProps(DragonBodySkin skin) {
        this.skin=skin;Width=1254;Height=1254;IsHitTestVisible=false;
        cover=Paint("#9178C3");paper=Paint("#FFF5DE");shadow=Paint("#E5D3BE");
        gold=Paint("#E3AB62");ink=Paint("#5B4967");
        edge=new Pen(ink,5);edge.LineJoin=PenLineJoin.Round;edge.Freeze();
        rule=new Pen(shadow,4);rule.Freeze();
    }
    static Brush Paint(string value){
        var b=new SolidColorBrush((Color)ColorConverter.ConvertFromString(value));b.Freeze();return b;
    }
    public string Advance(string activity,string target) {
        double now=clock.Elapsed.TotalSeconds;
        if(activity!="running"){
            if(shown!=""){shown="";InvalidateVisual();}
            lowerAt=-1;return activity;
        }
        if(target!="reading" && target!="writing")target="";
        if(shown=="" && target!=""){shown=target;since=now;}
        if(shown=="")return activity;
        if(target==shown)lowerAt=-1;
        else if(lowerAt<0){
            double age=now-since;
            // Finish the current page or pen stroke, then put the prop down.
            lowerAt=since+Math.Max(1,Math.Ceiling(age/Beat))*Beat;
        }
        amount=Math.Min(1,(now-since)/Travel);
        if(lowerAt>=0 && now>=lowerAt){
            amount=Math.Max(0,1-(now-lowerAt)/Travel);
            if(amount==0){shown=target;since=now;lowerAt=-1;}
        }
        phase=(now-since)/Beat;InvalidateVisual();
        return shown==""?activity:shown;
    }
    static void Shape(DrawingContext dc,Brush fill,Pen pen,params Point[] points){
        var shape=new StreamGeometry();
        using(var c=shape.Open()){
            c.BeginFigure(points[0],true,true);
            for(int i=1;i<points.Length;i++)c.LineTo(points[i],true,false);
        }
        shape.Freeze();dc.DrawGeometry(fill,pen,shape);
    }
    static Point P(double x,double y){return new Point(x,y);}
    protected override void OnRender(DrawingContext dc){
        if(shown=="" || amount<=0)return;
        var left=skin.Grip(5,455,817);var right=skin.Grip(8,799,818);
        double x=left.X+68,y=left.Y-22,drop=22*(1-amount);
        dc.PushOpacity(amount);
        dc.PushTransform(new TranslateTransform(0,drop));
        if(shown=="reading"){
            x=(left.X+right.X)*.5;
            double spread=Math.Max(.75, Math.Min(1.55,(right.X-left.X+20)/215));
            dc.PushTransform(new ScaleTransform(spread,1,x,y));
            Shape(dc,cover,edge,P(x-117,y-67),P(x,y-47),P(x+108,y-69),P(x+109,y+50),P(x,y+70),P(x-117,y+47));
            Shape(dc,paper,edge,P(x-110,y-74),P(x,y-52),P(x+103,y-77),P(x+103,y+37),P(x,y+60),P(x-110,y+37));
            dc.DrawLine(rule,P(x,y-51),P(x,y+55));
            for(int i=0;i<3;i++){
                dc.DrawLine(rule,P(x-94,y-45+i*20),P(x-22,y-30+i*20));
                dc.DrawLine(rule,P(x+18,y-31+i*20),P(x+87,y-47+i*20));
            }
            double turn=Math.Min(1,Math.Max(0,(phase%1-.52)/.42));
            if(turn>0 && turn<1){
                double tip=Math.Cos(turn*Math.PI)*100, lift=Math.Sin(turn*Math.PI)*33;
                Shape(dc,paper,rule,P(x,y-52),P(x+tip,y-72-lift),P(x+tip,y+36-lift),P(x,y+58));
            }
            dc.Pop();
        }else{
            // The paper stays in the left hand; the pencil follows the other wrist.
            double tipX=right.X-48,tipY=right.Y+43;
            double outer=Math.Max(x+98,tipX+20);
            Shape(dc,paper,edge,P(x-94,y-13),P(outer,y-4),P(outer-11,Math.Max(y+82,tipY+15)),P(x-108,y+69));
            for(int i=0;i<3;i++) dc.DrawLine(rule,P(x-73,y+9+i*15),P(x+24,y+14+i*15));
            double endX=right.X+86,endY=right.Y-25;
            double mark=Math.Min(27,5+22*(phase*3%1));
            dc.DrawLine(edge,P(tipX-mark,tipY+2),P(tipX,tipY));
            Shape(dc,gold,edge,P(tipX+8,tipY-10),P(endX,endY),P(endX+5,endY+9),P(tipX+13,tipY-1));
            Shape(dc,cover,edge,P(endX,endY),P(endX+8,endY-4),P(endX+13,endY+5),P(endX+5,endY+9));
            Shape(dc,ink,null,P(tipX+8,tipY-10),P(tipX+13,tipY-1),P(tipX,tipY));
        }
        dc.Pop();dc.Pop();
    }
}
