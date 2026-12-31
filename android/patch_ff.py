# The converter is a standard Linux build. Android can stop apps that call set_robust_list, which is optional,
# so those calls are replaced with "not supported" (-ENOSYS), an answer the C library already handles.
# On 32-bit devices, which many TVs are, Android also stops apps that call send and recv. They become sendto and
# recvfrom, which do the same when the last two arguments are 0.
import struct,sys
src,dst=sys.argv[1:]; b=bytearray(open(src,'rb').read()); n=0
if b[4]==2:
    for p in range(0,len(b)-4,4):
        if b[p:p+4]==b'\x01\x00\x00\xd4':
            for k in range(1,25):
                w,=struct.unpack_from('<I',b,p-4*k)
                if w&0xffe0001f==0xd2800008:
                    if (w>>5)&0xffff==99: b[p:p+4]=struct.pack('<I',0x928004a0); n+=1   # mov x0,#-38
                    break
else:
    i=b.find(b'\x4f\xf4\xa9\x7c')                       # mov.w ip,#338, followed by a call to the C library's syscall helper
    while i>=0:
        for p in range(i+4,i+16,2):
            h,h2=struct.unpack_from('<HH',b,p)
            if h&0xf800==0xf000 and h2&0xc000==0xc000: b[p:p+4]=b'\x6f\xf0\x25\x00'; n+=1; break   # mvn.w r0,#37 = -38
        i=b.find(b'\x4f\xf4\xa9\x7c',i+4)
    for old,new in ((289,290),(291,292)):                   # send -> sendto, recv -> recvfrom
        call=lambda k: struct.pack('<HH',0xf240|k>>12,(k>>8&7)<<12|7<<8|k&255)+b'\x00\xdf'   # movw r7,#k; svc #0
        at=b.find(b'\x80\xb4'+call(old)); fail=at+0x6e       # push {r7}, then the call. fail: where the function sets errno
        assert at>0 and b[at+0x2e:at+0x38]==b'\x80\xb4\x08\xd1'+call(old) and b[fail:fail+4]==b'\x00\xb5\x01\xb4'
        for p in (at,at+0x20):                              # without and with a check whether the thread should stop
            # push {r4,r5,r7}; movs r4,#0; movs r5,#0; the call; pop {r4,r5,r7}; cmn r0,#4096; it lo; bxlo lr; b fail
            code=b'\xb0\xb4\x00\x24\x00\x25'+call(new)+b'\xb0\xbc\x10\xf5\x80\x5f\x38\xbf\x70\x47'
            code+=struct.pack('<H',0xe000|(fail-(p+len(code)+4))//2); b[p:p+len(code)]=code; n+=1
        end=b.find(call(old),at+0x20); b[end:end+6]=call(new)   # its leftover, which nothing reaches anymore
        assert b.find(call(old))<0
print(src.split('/')[-1],'calls replaced:',n); assert n; open(dst,'wb').write(b)
